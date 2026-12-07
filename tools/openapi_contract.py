"""Read the published staff API and validate synthetic HTTP responses."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

from jsonschema import Draft202012Validator, FormatChecker, SchemaError
import yaml

ROOT = Path(__file__).resolve().parents[1]
OPENAPI = ROOT / "docs/design/openapi.yaml"
HTTP_METHODS = {"get", "post", "put", "patch", "delete", "head", "options", "trace"}
# The explicit list makes a missing RFC 3339 dependency fail at startup.
RESPONSE_FORMATS = FormatChecker(formats=("date", "date-time", "email", "uuid"))


class ContractError(ValueError):
    """A contract mismatch with a message that excludes response values."""


class UniqueKeyLoader(yaml.SafeLoader):
    def construct_mapping(self, node, deep=False):
        seen = set()
        for key_node, _ in node.value:
            key = self.construct_object(key_node, deep=False)
            if key in seen:
                raise ContractError(f"Duplicate OpenAPI key at line {key_node.start_mark.line + 1}: {key!r}")
            seen.add(key)
        return super().construct_mapping(node, deep=deep)


def read_contract():
    return Contract(yaml.load(OPENAPI.read_text(), Loader=UniqueKeyLoader))


def registered_routes():
    """Inventory both actual ServeMux registrations, without starting a database."""
    with tempfile.TemporaryDirectory(prefix="cb-api-patterns-") as state:
        patterns = Path(state) / "routes.json"
        result = subprocess.run(
            ["go", "test", "-count=1", "-run", "^TestStaffAPIRouteInventory$", "./internal/staff"],
            cwd=ROOT,
            env={**os.environ, "CASEBATON_HTTP_ROUTE_INVENTORY": str(patterns)},
            capture_output=True,
            text=True,
        )
        if result.returncode:
            raise ContractError("Could not inventory staff routes:\n" + result.stdout + result.stderr)
        return set(json.loads(patterns.read_text()))


class Contract:
    def __init__(self, document):
        if document.get("openapi") != "3.1.0":
            raise ContractError("The staff contract must declare OpenAPI 3.1.0")
        self.document = document
        self.operations = {
            f"{method.upper()} {path}": operation
            for path, methods in document["paths"].items()
            for method, operation in methods.items()
            if method in HTTP_METHODS
        }
        self.validators = {}

    def resolve(self, value):
        while "$ref" in value:
            ref = value["$ref"]
            if not ref.startswith("#/components/"):
                raise ContractError(f"Expected a local OpenAPI component reference: {ref}")
            value = self.document
            for key in ref[2:].split("/"):
                value = value[key.replace("~1", "/").replace("~0", "~")]
        return value

    def check_routes(self, registered):
        undocumented = registered - self.operations.keys()
        stale = self.operations.keys() - registered
        if undocumented or stale:
            raise ContractError(
                "OpenAPI route parity failed. "
                f"Undocumented registrations: {sorted(undocumented)}. Not registered: {sorted(stale)}."
            )

    def check_schemas(self):
        for name, schema in self.document["components"].get("schemas", {}).items():
            try:
                Draft202012Validator.check_schema(schema)
            except SchemaError as error:
                location = "/".join(str(part) for part in error.absolute_path)
                raise ContractError(f"Invalid JSON Schema for {name} at {location}") from None

    def validate(self, route, status, content_type, body):
        prefix = f"{route} HTTP {status}"
        if route not in self.operations:
            raise ContractError(f"{prefix}: undocumented route")
        responses = self.operations[route]["responses"]
        if str(status) not in responses:
            raise ContractError(f"{prefix}: undocumented status")
        response = self.resolve(responses[str(status)])
        content = response.get("content", {})
        if not content:
            if body or content_type:
                raise ContractError(f"{prefix}: expected an empty body and no media type")
            return
        media_type = content_type.partition(";")[0].strip().lower()
        if media_type not in content:
            raise ContractError(f"{prefix}: received media type {media_type or '(absent)'}, expected {', '.join(content)}")
        if media_type != "application/json" and not media_type.endswith("+json"):
            raise ContractError(f"{prefix}: no validator for media type {media_type}")
        schema = content[media_type].get("schema")
        if schema is None:
            raise ContractError(f"{prefix}: documented JSON has no schema")
        key = (route, status, media_type)
        if key not in self.validators:
            root = {
                "components": self.document["components"],
                "$defs": {"response": schema},
                "$ref": "#/$defs/response",
            }
            self.validators[key] = Draft202012Validator(root, format_checker=RESPONSE_FORMATS)
        try:
            value = json.loads(body)
        except (ValueError, UnicodeError):
            raise ContractError(f"{prefix}: invalid JSON body") from None
        error = next(self.validators[key].iter_errors(value), None)
        if error is not None:
            location = "/".join(str(part) for part in error.absolute_path) or "(body)"
            raise ContractError(f"{prefix}: {location} failed {error.validator}")

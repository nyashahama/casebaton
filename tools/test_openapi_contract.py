"""Negative checks for the real-response OpenAPI validator."""
import unittest

from openapi_contract import Contract, ContractError


class ContractChecks(unittest.TestCase):
    def setUp(self):
        self.contract = Contract({
            "openapi": "3.1.0",
            "paths": {"/v1/items": {"get": {"responses": {
                "200": {"content": {"application/json": {"schema": {"$ref": "#/components/schemas/Directory"}}}},
                "204": {"description": "No data"},
            }}}},
            "components": {"schemas": {
                "Directory": {
                    "type": "object", "additionalProperties": False, "required": ["items"],
                    "properties": {"items": {"type": "array", "items": {
                        "type": "object", "additionalProperties": False, "required": ["id", "owner"],
                        "properties": {
                            "id": {"type": "string"},
                            "owner": {"type": ["string", "null"]},
                            "observedAt": {"type": "string", "format": "date-time"},
                        },
                    }}},
                },
            }},
        })

    def test_validates_each_member_and_nullable_fields(self):
        self.check(b'{"items":[{"id":"a","owner":"staff"},{"id":"b","owner":null}]}')
        with self.assertRaisesRegex(ContractError, r'items/1/owner'):
            self.check(b'{"items":[{"id":"a","owner":null},{"id":"b","owner":42}]}')
        with self.assertRaisesRegex(ContractError, r'items/1.*required'):
            self.check(b'{"items":[{"id":"a","owner":null},{"id":"b"}]}')

    def test_refuses_undocumented_route_status_and_media_type(self):
        with self.assertRaisesRegex(ContractError, 'undocumented route'):
            self.contract.validate("POST /v1/items", 200, "application/json", b'{}')
        with self.assertRaisesRegex(ContractError, 'undocumented status'):
            self.contract.validate("GET /v1/items", 201, "application/json", b'{}')
        with self.assertRaisesRegex(ContractError, 'media type'):
            self.contract.validate("GET /v1/items", 200, "text/plain", b'{"items":[]}')

    def test_rejects_extra_fields_without_reporting_values(self):
        secret = "private-recipient"
        with self.assertRaisesRegex(ContractError, "additionalProperties") as failure:
            self.check(f'{{"items":[{{"id":"a","owner":null,"surprise":"{secret}"}}]}}'.encode())
        self.assertNotIn(secret, str(failure.exception))

    def test_rejects_invalid_rfc3339_datetime_in_valid_json(self):
        self.check(b'{"items":[{"id":"a","owner":null,"observedAt":"2026-02-28T23:59:59.123+02:00"}]}')
        with self.assertRaisesRegex(ContractError, r"items/0/observedAt failed format"):
            self.check(b'{"items":[{"id":"a","owner":null,"observedAt":"2026-02-30T23:59:59.123+02:00"}]}')

    def test_no_content_means_no_body(self):
        self.contract.validate("GET /v1/items", 204, "", b'')
        with self.assertRaisesRegex(ContractError, "empty body"):
            self.contract.validate("GET /v1/items", 204, "application/json", b'{}')

    def test_route_parity_catches_new_and_removed_registrations(self):
        self.contract.check_routes({"GET /v1/items"})
        with self.assertRaisesRegex(ContractError, "POST /v1/new"):
            self.contract.check_routes({"GET /v1/items", "POST /v1/new"})
        with self.assertRaisesRegex(ContractError, "Not registered.*GET /v1/items"):
            self.contract.check_routes(set())

    def check(self, body):
        self.contract.validate("GET /v1/items", 200, "application/json; charset=utf-8", body)


if __name__ == "__main__":
    unittest.main()

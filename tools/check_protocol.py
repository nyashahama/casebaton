"""A finite design model for one slot, two patients, and a lost acknowledgement.

Run with Python 3.10 or later. This model has no network or database access.
"""
from collections import deque
from dataclasses import dataclass, replace


@dataclass(frozen=True)
class State:
    move: str = "open"
    hospital: str = "unchanged"
    protected: bool = True
    shows_free: bool = True
    second_offer: bool = False


def transitions(s, variant):
    if s.move == "open":
        yield "patient accepts", replace(s, move="prepared")
        yield "offer expires", replace(s, move="expired", protected=False)
    if s.move == "prepared":
        yield "submit", replace(s, move="submitted", hospital="pending")
        yield "withdraw before handoff", replace(s, move="withdrawn", protected=False)
    if s.move == "submitted":
        yield "acknowledgement lost", replace(
            s, move="unknown", protected=(variant != "release_on_timeout")
        )
    if s.hospital == "pending":
        yield "hospital commits", replace(s, hospital="moved")
        yield "hospital rejects definitively", replace(s, hospital="refused")
        yield "partial evidence appears", replace(s, hospital="split")
    if s.hospital == "split":
        yield "hospital repairs and commits", replace(s, hospital="moved")
        yield "hospital voids and restores origin", replace(s, hospital="refused")
    if s.move in {"submitted", "unknown", "conflict"}:
        if s.hospital == "moved":
            yield "read both ends and matching final result", replace(
                s, move="confirmed", protected=False, shows_free=False
            )
        if s.hospital == "refused":
            yield "read both ends and definitive refusal", replace(
                s, move="not_applied", protected=False
            )
        if s.hospital == "split":
            yield "read inconsistent endpoints", replace(s, move="conflict")
        if s.hospital == "pending" and variant == "empty_means_rejected":
            yield "treat an empty read as final refusal", replace(
                s, move="not_applied", protected=False
            )
    if not s.protected and s.shows_free and not s.second_offer:
        yield "offer same slot to second patient", replace(s, second_offer=True)


def explore(variant):
    initial = State()
    queue = deque([(initial, ())])
    visited = {initial}
    while queue:
        current, path = queue.popleft()
        if current.second_offer and current.hospital in {"pending", "moved", "split"}:
            return visited, path
        for message, next_state in transitions(current, variant):
            if next_state not in visited:
                visited.add(next_state)
                queue.append((next_state, (*path, message)))
    return visited, None


def main():
    visited, counterexample = explore("design")
    assert counterexample is None
    assert {"confirmed", "not_applied", "unknown", "conflict", "expired"} <= {
        s.move for s in visited
    }
    assert any(s.second_offer and s.move == "not_applied" for s in visited)
    print(f"Design: {len(visited)} reachable states, no unsafe second offer")
    for variant in ("release_on_timeout", "empty_means_rejected"):
        _, path = explore(variant)
        assert path is not None
        print(f"{variant}: {' -> '.join(path)}")


if __name__ == "__main__":
    main()

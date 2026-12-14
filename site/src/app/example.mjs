// Public fictional example. Refresh from the pinned seed with node extract.mjs <repo>.
export default {
  "digest": "42d48df435840768f00129f939195b86016ca432462ab3222c4b690677cf3378",
  "place": "Kestrel Park Day Hospital",
  "snapshot": "Fri 13 Mar 2026 · 14:08",
  "persons": {
    "thandi": {
      "name": "Thandi M.",
      "role": "clerk",
      "title": "Theatre clerk",
      "initials": "TM"
    },
    "lerato": {
      "name": "Lerato N.",
      "role": "manager",
      "title": "Theatre manager",
      "initials": "LN"
    },
    "sipho": {
      "name": "Sipho K.",
      "role": "booker",
      "title": "Hospital booker",
      "initials": "SK"
    },
    "anele": {
      "name": "Anele D.",
      "role": "practice",
      "title": "Practice coordinator",
      "initials": "AD"
    },
    "botha": {
      "name": "Dr L. Botha",
      "role": "surgeon",
      "title": "Ophthalmic surgeon",
      "initials": "LB"
    },
    "pillay": {
      "name": "Dr R. Pillay",
      "role": "anaesthetist",
      "title": "Anaesthetist",
      "initials": "RP"
    },
    "joseph": {
      "name": "Joseph T.",
      "role": "pharmacy",
      "title": "Pharmacy and stock",
      "initials": "JT"
    },
    "marike": {
      "name": "Marike V.",
      "role": "finance",
      "title": "Finance reviewer",
      "initials": "MV"
    },
    "kabelo": {
      "name": "Kabelo R.",
      "role": "admin",
      "title": "Site administrator",
      "initials": "KR"
    },
    "naidoo": {
      "name": "Dr A. Naidoo",
      "role": "surgeon",
      "title": "Ophthalmic surgeon",
      "initials": "AN"
    },
    "nomsa": {
      "name": "Nomsa Z.",
      "role": "clerk",
      "title": "Theatre clerk",
      "initials": "NZ"
    },
    "priya": {
      "name": "Priya S.",
      "role": "practice",
      "title": "Practice coordinator",
      "initials": "PS"
    }
  },
  "week": [
    {
      "date": "2026-03-16",
      "label": "Mon 16 Mar",
      "doctor": "botha",
      "version": 14,
      "events": [
        {
          "id": "opening",
          "start": "08:00",
          "end": "08:45",
          "problems": []
        },
        {
          "id": "CB-015",
          "start": "08:45",
          "end": "09:30",
          "initials": "Z.M.",
          "problems": []
        },
        {
          "id": "CB-031",
          "start": "09:30",
          "end": "10:15",
          "initials": "L.K.",
          "problems": [
            "Approval on file covers 23 March only"
          ],
          "due": {
            "owner": "anele",
            "when": "Fri 13 Mar · 14:30",
            "today": true
          }
        },
        {
          "id": "CB-019",
          "start": "10:15",
          "end": "11:00",
          "initials": "P.S.",
          "problems": [
            "Review dated 2 Mar was for 25 Mar"
          ],
          "due": {
            "owner": "pillay",
            "when": "Fri 13 Mar · 16:15",
            "today": true
          }
        }
      ]
    },
    {
      "date": "2026-03-17",
      "label": "Tue 17 Mar",
      "doctor": "naidoo",
      "version": 9,
      "events": [
        {
          "id": "CB-027",
          "start": "08:00",
          "end": "08:45",
          "initials": "M.V.",
          "problems": [
            "Toric lens on order, supplier ETA Tue 07:00"
          ],
          "due": {
            "owner": "joseph",
            "when": "Fri 13 Mar · 15:00",
            "today": true
          }
        },
        {
          "id": "CB-033",
          "start": "08:45",
          "end": "09:30",
          "initials": "S.G.",
          "problems": [
            "Pre-operative review not yet attested"
          ],
          "due": {
            "owner": "pillay",
            "when": "Mon 16 Mar · 16:00",
            "today": false
          }
        },
        {
          "id": "CB-034",
          "start": "09:30",
          "end": "10:15",
          "initials": "H.K.",
          "problems": [
            "Escort for discharge not yet arranged"
          ],
          "due": {
            "owner": "priya",
            "when": "Mon 16 Mar · 10:00",
            "today": false
          }
        },
        {
          "id": "CB-037",
          "start": "10:15",
          "end": "11:15",
          "initials": "A.M.",
          "problems": []
        }
      ]
    },
    {
      "date": "2026-03-18",
      "label": "Wed 18 Mar",
      "doctor": "botha",
      "version": 11,
      "events": [
        {
          "id": "CB-029",
          "start": "08:00",
          "end": "08:45",
          "initials": "E.F.",
          "problems": [
            "Anaesthesia review not yet attested"
          ],
          "due": {
            "owner": "pillay",
            "when": "Mon 16 Mar · 12:00",
            "today": false
          }
        },
        {
          "id": "CB-030",
          "start": "08:45",
          "end": "09:30",
          "initials": "C.O.",
          "problems": [
            "Lens not yet reserved"
          ],
          "due": {
            "owner": "joseph",
            "when": "Mon 16 Mar · 12:00",
            "today": false
          }
        },
        {
          "id": "CB-032",
          "start": "09:30",
          "end": "10:30",
          "initials": "B.N.",
          "problems": [
            "Transport only after 09:00. Arrangement not recorded"
          ],
          "due": {
            "owner": "anele",
            "when": "Tue 17 Mar · 12:00",
            "today": false
          }
        },
        {
          "id": "CB-024",
          "start": "10:30",
          "end": "11:15",
          "initials": "N.D.",
          "problems": []
        }
      ]
    }
  ],
  "people": [
    {
      "id": "CB-024",
      "initials": "N.D.",
      "waitingSince": "18 Aug 2025",
      "tier": 1,
      "optIn": true,
      "booking": "Wed 18 Mar · 10:30",
      "fit": "ready",
      "reason": "Funding, lens, team and anaesthesia verified for Monday"
    },
    {
      "id": "CB-035",
      "initials": "F.H.",
      "waitingSince": "4 Sep 2025",
      "tier": 1,
      "optIn": true,
      "booking": null,
      "fit": "blocked",
      "reason": "Funding approval covers April admissions only"
    },
    {
      "id": "CB-029",
      "initials": "E.F.",
      "waitingSince": "25 Aug 2025",
      "tier": 1,
      "optIn": true,
      "booking": "Wed 18 Mar · 08:00",
      "fit": "blocked",
      "reason": "Anaesthesia review not yet attested"
    },
    {
      "id": "CB-032",
      "initials": "B.N.",
      "waitingSince": "29 Aug 2025",
      "tier": 1,
      "optIn": true,
      "booking": "Wed 18 Mar · 09:30",
      "fit": "blocked",
      "reason": "Transport arrives after 09:00. The opening starts at 08:00"
    },
    {
      "id": "CB-036",
      "initials": "I.W.",
      "waitingSince": "11 Sep 2025",
      "tier": 2,
      "optIn": false,
      "booking": null,
      "fit": "not_opted_in",
      "reason": "Has not opted in to earlier dates"
    }
  ],
  "checks": [
    {
      "kind": "clinical",
      "verifier": "Dr L. Botha",
      "source": "Clinical record CR-4116",
      "summary": "Procedure and side attested",
      "validFor": "Any date before 31 Mar",
      "state": "verified"
    },
    {
      "kind": "anaesthesia",
      "verifier": "Dr R. Pillay",
      "source": "Anaesthesia note AN-2216",
      "summary": "Day-case anaesthetic plan attested",
      "validFor": "Mon 16 or Wed 18 Mar",
      "state": "verified"
    },
    {
      "kind": "funding",
      "verifier": "Anele D.",
      "source": "AUTH-88326",
      "summary": "Scheme approval covers this admission",
      "validFor": "Mon 16 – Fri 27 Mar",
      "state": "verified"
    },
    {
      "kind": "lens",
      "verifier": "Joseph T.",
      "source": "Stock reservation SR-626",
      "summary": "Specified lens in stock and reserved",
      "validFor": "Mon 16 or Wed 18 Mar",
      "state": "verified"
    }
  ],
  "register": [
    {
      "caseId": "CB-001",
      "outcome": "completed",
      "registerRef": "REG-0311-01",
      "episodeRef": "EP-7710",
      "ledgerRef": "LG-30211",
      "amountMinor": 1845000,
      "finance": "reconciled"
    },
    {
      "caseId": "CB-002",
      "outcome": "completed",
      "registerRef": "REG-0311-02",
      "episodeRef": "EP-7711",
      "ledgerRef": "LG-30212",
      "amountMinor": 1845000,
      "finance": "linked"
    },
    {
      "caseId": "CB-003",
      "outcome": "completed",
      "registerRef": "REG-0311-03",
      "episodeRef": "EP-7712",
      "finance": "pending"
    },
    {
      "caseId": "CB-004",
      "outcome": "cancelled_day",
      "registerRef": "REG-0311-04",
      "episodeRef": "EP-7713",
      "finance": "reconciled"
    },
    {
      "caseId": "CB-005",
      "outcome": "completed",
      "registerRef": "REG-0311-05",
      "episodeRef": "EP-7714",
      "finance": "pending"
    }
  ],
  "release": {
    "at": "Thu 12 Mar · 16:40",
    "approvedBy": "Lerato N.",
    "approvedAt": "17:05",
    "checks": {
      "room": true,
      "surgeon": true,
      "anaesthesia": true,
      "recovery": true
    },
    "before": "Sat 14 Mar · 12:00",
    "callDue": "16:00",
    "dateDue": "Mon 16 Mar · 12:00",
    "dateOwner": "Anele D."
  },
  "pair": [
    {
      "day": "Thu 19 Mar",
      "at": "09:45"
    },
    {
      "day": "Mon 16 Mar",
      "at": "12:30"
    }
  ],
  "histories": [
    {
      "id": "CB-016",
      "initials": "K.M.",
      "status": "confirmed",
      "checks": {
        "destination": true,
        "origin": true,
        "linked": true
      },
      "record": "HB-55120",
      "booker": "sipho",
      "clerk": "thandi",
      "dates": [
        {
          "day": "Thu 19 Mar",
          "at": "09:45"
        },
        {
          "day": "Mon 16 Mar",
          "at": "12:30"
        }
      ],
      "stamps": [
        "Thu 11:12",
        "Fri 12:06",
        "Fri 12:22"
      ],
      "call": "14:30",
      "review": null
    },
    {
      "id": "CB-021",
      "initials": "W.S.",
      "status": "unknown",
      "checks": {
        "destination": true,
        "origin": false,
        "linked": false
      },
      "record": "HB-55131",
      "booker": "sipho",
      "clerk": "nomsa",
      "dates": [
        {
          "day": "Fri 20 Mar",
          "at": "10:00"
        },
        {
          "day": "Tue 17 Mar",
          "at": "12:00"
        }
      ],
      "stamps": [
        "Fri 10:51",
        "Fri 13:27",
        "Fri 13:58"
      ],
      "call": null,
      "review": "15:00"
    }
  ],
  "staffed": {
    "room": true,
    "surgeon": false,
    "anaesthesia": false,
    "recovery": false
  }
};

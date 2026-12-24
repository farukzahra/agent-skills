#!/usr/bin/env python3
"""Run a SQL solution against a local SQLite fixture and print JSON."""

import argparse
import json
import sqlite3
import sys


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--fixture", action="append", required=True)
    parser.add_argument("--solution", required=True)
    parser.add_argument("--max-rows", type=int, default=20)
    args = parser.parse_args()

    conn = sqlite3.connect(":memory:")
    try:
        for fixture_path in args.fixture:
            with open(fixture_path, "r", encoding="utf-8") as f:
                conn.executescript(f.read())
        with open(args.solution, "r", encoding="utf-8") as f:
            sql = f.read().strip()
        cur = conn.execute(sql)
        columns = [d[0] for d in (cur.description or [])]
        rows = cur.fetchmany(args.max_rows) if cur.description else []
        row_count = len(rows)
        if cur.description and row_count == args.max_rows:
            # Count the rest without materialising it all.
            row_count += sum(1 for _ in cur)
        print(
            json.dumps(
                {
                    "ok": True,
                    "columns": columns,
                    "rowCount": row_count,
                    "rows": [list(r) for r in rows],
                },
                default=str,
            )
        )
        return 0
    except Exception as exc:  # surface SQL/schema errors to the agent
        print(json.dumps({"ok": False, "error": str(exc)}))
        return 1
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())

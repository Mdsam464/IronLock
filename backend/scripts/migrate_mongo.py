"""Export or import all MongoDB collections using bson.json_util + gzip.

Useful when migrating off an IP-allowlisted MongoDB cluster (run `export` from
inside the source network, then `import` into your new MongoDB Atlas cluster).

Usage:
    python scripts/migrate_mongo.py export --uri "$MONGO_URL" --db ironlock_db --out ironlock_dump.json.gz
    python scripts/migrate_mongo.py import --uri "$NEW_MONGO_URL" --db ironlock_db --in ironlock_dump.json.gz
"""
from __future__ import annotations

import argparse
import gzip
from pathlib import Path

from bson import json_util
from pymongo import MongoClient


def export_db(uri: str, db_name: str, out_path: Path) -> None:
    client = MongoClient(uri, serverSelectionTimeoutMS=15000)
    db = client[db_name]
    collections = sorted(c for c in db.list_collection_names() if not c.startswith("system."))
    payload = {}
    for name in collections:
        docs = list(db[name].find({}))
        payload[name] = docs
        print(f"Exported {name}: {len(docs)} docs")
    with gzip.open(out_path, "wt", encoding="utf-8") as f:
        f.write(json_util.dumps(payload))
    print(f"Wrote {out_path} ({out_path.stat().st_size:,} bytes)")


def import_db(uri: str, db_name: str, in_path: Path, drop_existing: bool) -> None:
    client = MongoClient(uri, serverSelectionTimeoutMS=15000)
    db = client[db_name]
    with gzip.open(in_path, "rt", encoding="utf-8") as f:
        payload = json_util.loads(f.read())
    for name, docs in payload.items():
        if drop_existing:
            db[name].drop()
        if docs:
            db[name].insert_many(docs, ordered=False)
        print(f"Imported {name}: {len(docs)} docs")
    print("Import complete.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Export/import IronLock MongoDB database")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_exp = sub.add_parser("export")
    p_exp.add_argument("--uri", required=True)
    p_exp.add_argument("--db", default="ironlock_db")
    p_exp.add_argument("--out", default="ironlock_dump.json.gz")

    p_imp = sub.add_parser("import")
    p_imp.add_argument("--uri", required=True)
    p_imp.add_argument("--db", default="ironlock_db")
    p_imp.add_argument("--in", dest="in_file", required=True)
    p_imp.add_argument("--drop", action="store_true", help="Drop target collection before insert")

    args = parser.parse_args()
    if args.cmd == "export":
        export_db(args.uri, args.db, Path(args.out))
    else:
        import_db(args.uri, args.db, Path(args.in_file), args.drop)


if __name__ == "__main__":
    main()

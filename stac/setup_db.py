"""Prepare a database for the game and its STAC catalog. Safe to run again.

Installs or upgrades pgSTAC, then makes the two logins that use the database:

    fwl_app     the game. Owns its own tables and adds to the catalog.
    fwl_stac    the STAC API. Reads the catalog and nothing else.

Connects with the PG* variables, as an administrator. Cloud SQL's dataservices instance
is shared with other applications, so nothing here reaches outside this database except
the roles, which Postgres keeps for the whole instance.
"""

import os
import subprocess

import psycopg
from psycopg import sql

LOGINS = {
    "fwl_app": (os.environ["APP_PASSWORD"], "pgstac_ingest"),
    "fwl_stac": (os.environ["STAC_PASSWORD"], "pgstac_read"),
}


def role_exists(db: psycopg.Connection, name: str) -> bool:
    found = db.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", [name])
    return found.fetchone() is not None


def main() -> None:
    with psycopg.connect(autocommit=True) as db:
        database = sql.Identifier(db.info.dbname)
        db.execute("CREATE EXTENSION IF NOT EXISTS postgis")
        # Any login on the instance can connect to a new database until this.
        db.execute(
            sql.SQL("REVOKE CONNECT ON DATABASE {} FROM PUBLIC").format(database)
        )

        # pgSTAC makes these roles if they are missing and then acts as them. Since
        # Postgres 16 an administrator who isn't a superuser, as on Cloud SQL, has to be
        # given that right, so make them first.
        for group in ("pgstac_admin", "pgstac_read", "pgstac_ingest"):
            name = sql.Identifier(group)
            if not role_exists(db, group):
                db.execute(sql.SQL("CREATE ROLE {}").format(name))
            db.execute(
                sql.SQL("GRANT {} TO CURRENT_USER WITH INHERIT TRUE, SET TRUE").format(
                    name
                )
            )

    subprocess.run(["pypgstac", "migrate"], check=True)

    with psycopg.connect(autocommit=True) as db:
        for login, (password, group) in LOGINS.items():
            name = sql.Identifier(login)
            exists = role_exists(db, login)
            db.execute(
                sql.SQL("{} ROLE {} LOGIN PASSWORD {}").format(
                    sql.SQL("ALTER" if exists else "CREATE"),
                    name,
                    sql.Literal(password),
                )
            )
            db.execute(sql.SQL("GRANT {} TO {}").format(sql.Identifier(group), name))
            db.execute(
                sql.SQL("GRANT CONNECT ON DATABASE {} TO {}").format(database, name)
            )
        db.execute("GRANT USAGE, CREATE ON SCHEMA public TO fwl_app")
    print("The database is ready")


if __name__ == "__main__":
    main()

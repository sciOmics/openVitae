"""Command-line interface: ``openvitae <command>``."""

import argparse
import datetime as dt
import getpass
import json
import logging
import re
import sys
from pathlib import Path
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.backup import create_backup
from openvitae.config import Settings, get_settings
from openvitae.db import create_db_engine
from openvitae.migrate import make_migration, upgrade_database
from openvitae.models import User
from openvitae.security import TRUST_LINK_SECONDS, hash_password, new_trust_link_token
from openvitae.services.accounts import (
    clear_two_factor,
    revoke_access_tokens,
    revoke_other_sessions,
)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="openvitae", description="openVitae server")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("serve", help="apply database migrations, then start the web server")
    commands.add_parser("migrate", help="apply database migrations")
    commands.add_parser("backup", help="write a database backup now")
    makemigrations = commands.add_parser(
        "makemigrations", help="generate a migration from model changes (development)"
    )
    makemigrations.add_argument("-m", "--message", required=True)
    openapi = commands.add_parser("openapi", help="write the OpenAPI schema as JSON")
    openapi.add_argument("-o", "--output", type=Path, help="file to write (default: stdout)")
    reset = commands.add_parser("reset-password", help="set a new password and sign out a user")
    reset.add_argument("username")
    trust = commands.add_parser(
        "trust-device",
        help="a link that lets a new phone or browser sign in while guesses hold up new devices",
    )
    trust.add_argument("username")
    disable_2fa = commands.add_parser(
        "disable-2fa", help="turn off two-factor sign-in for a user who lost their codes"
    )
    disable_2fa.add_argument("username")
    convert = commands.add_parser(
        "convert-workbook",
        help="turn a training spreadsheet (.xlsx) into an import .zip (or upload the .xlsx itself)",
    )
    convert.add_argument("workbook", type=Path)
    convert.add_argument("-o", "--output", type=Path, help="the .zip to write")
    demo = commands.add_parser(
        "demo",
        help="fill a new server with made-up data, to try it out or take screenshots",
    )
    demo.add_argument("--weeks", type=int, default=12, help="how many weeks, up to yesterday")
    demo.add_argument("--username", default="demo", help="the account to make (default: demo)")
    demo.add_argument("--zip", type=Path, help="only write the data as an import .zip")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    settings = get_settings()
    logging.basicConfig(level=settings.log_level.upper(), format="%(levelname)s: %(message)s")

    if args.command == "convert-workbook":
        return _convert_workbook(args.workbook, args.output)
    if args.command == "demo" and args.zip:
        return _demo_zip(args.zip, args.weeks)

    if args.command == "openapi":
        from openvitae.main import create_app

        schema = json.dumps(create_app(settings).openapi(), indent=2) + "\n"
        if args.output:
            args.output.write_text(schema)
        else:
            sys.stdout.write(schema)
        return 0

    settings.data_dir.mkdir(parents=True, exist_ok=True)
    engine = create_db_engine(settings.db_path)

    if args.command in ("serve", "migrate"):
        upgrade_database(engine, settings)
        engine.dispose()
        if args.command == "serve":
            import uvicorn

            uvicorn.run(
                "openvitae.main:create_app",
                factory=True,
                host=settings.host,
                port=settings.port,
                log_level=settings.log_level,
                proxy_headers=True,
                forwarded_allow_ips=settings.forwarded_allow_ips,
            )
    elif args.command == "backup":
        print(create_backup(settings.db_path, settings.backups_dir, label="manual"))
    elif args.command == "makemigrations":
        make_migration(engine, settings, args.message)
    elif args.command == "reset-password":
        return _reset_password(engine, args.username)
    elif args.command == "trust-device":
        return _trust_device(engine, settings, args.username)
    elif args.command == "disable-2fa":
        return _disable_two_factor(engine, args.username)
    elif args.command == "demo":
        upgrade_database(engine, settings)
        return _demo(engine, args.username, args.weeks)
    return 0


def _find_user(db: Session, username: str) -> User | None:
    user = db.scalar(select(User).where(User.username == username.lower()))
    if user is None:
        print(f"No user named {username!r}", file=sys.stderr)
    return user


def _disable_two_factor(engine, username: str) -> int:
    with Session(engine) as db:
        user = _find_user(db, username)
        if user is None:
            return 1
        clear_two_factor(db, user)
        revoke_other_sessions(db, user)
        db.commit()
    print(f"Two-factor sign-in is off for {username}, who has been signed out everywhere.")
    return 0


def _reset_password(engine, username: str) -> int:
    with Session(engine) as db:
        user = _find_user(db, username)
        if user is None:
            return 1
        password = getpass.getpass("New password: ")
        if len(password) < 12:
            print("Passwords must be at least 12 characters", file=sys.stderr)
            return 1
        if getpass.getpass("Repeat new password: ") != password:
            print("Passwords don't match", file=sys.stderr)
            return 1
        user.password_hash = hash_password(password)
        revoke_other_sessions(db, user)
        tokens = revoke_access_tokens(db, user)
        db.commit()
    revoked = f" and {tokens} access token{'s' if tokens != 1 else ''} revoked" if tokens else ""
    print(f"Password updated; {username} has been signed out everywhere{revoked}.")
    return 0


def _trust_device(engine, settings: Settings, username: str) -> int:
    with Session(engine) as db:
        user = _find_user(db, username)
        if user is None:
            return 1
        name = user.username
    query = urlencode({"user": name, "token": new_trust_link_token(settings.secrets_dir, name)})
    print(
        f"Within {TRUST_LINK_SECONDS // 60} minutes, open this in the browser or installed app"
        " you want to sign in with, after your openVitae address (https://…):\n\n"
        f"  /api/v1/auth/trust-device?{query}\n\n"
        "That browser can then sign in even while someone's failed guesses are holding up new"
        " devices. It still needs the password, and the code if two-factor sign-in is on."
    )
    return 0


def _convert_workbook(workbook: Path, output: Path | None) -> int:
    """Write the import files a spreadsheet converts to, with what was guessed on the way."""
    from openvitae.services.portability import RowError, read_upload, write_zip

    try:
        upload = read_upload(workbook.name, workbook.read_bytes())
    except (OSError, RowError) as error:
        print(error, file=sys.stderr)
        return 1
    target = output or workbook.with_suffix(".openvitae.zip")
    target.write_bytes(write_zip(upload.files))
    for note in upload.notes:
        print(f"- {note}")
    print(f"Wrote {target}: import it in Settings, under Your data.")
    return 0


def _new_password(prompt: str) -> str | None:
    password = getpass.getpass(prompt)
    if len(password) < 12:
        print("Passwords must be at least 12 characters", file=sys.stderr)
        return None
    if getpass.getpass("Repeat it: ") != password:
        print("Passwords don't match", file=sys.stderr)
        return None
    return password


def _demo_zip(output: Path, weeks: int) -> int:
    """Made-up data as an import .zip, for a server that has an account already."""
    from openvitae.services.demo import demo_files
    from openvitae.services.portability import write_zip

    output.write_bytes(write_zip(demo_files(dt.date.today(), weeks)))
    print(f"Wrote {output}: import it in Settings -> Your data.")
    return 0


def _demo(engine, username: str, weeks: int) -> int:
    """An account filled with made-up data, on a server that has none yet."""
    from openvitae.api.profile import new_profile
    from openvitae.services.demo import demo_files
    from openvitae.services.exercises import add_starter_exercises
    from openvitae.services.portability import import_files

    if not re.fullmatch(r"[A-Za-z0-9_.-]{3,64}", username):
        print("Usernames are 3-64 letters, numbers, dots, dashes or underscores", file=sys.stderr)
        return 1
    with Session(engine) as db:
        if db.scalar(select(User.id).limit(1)) is not None:
            print(
                "This server has an account already. Write the data as a .zip with --zip and "
                "import it in Settings -> Your data instead.",
                file=sys.stderr,
            )
            return 1
        password = _new_password(f"Password for {username}: ")
        if password is None:
            return 1
        user = User(
            username=username.lower(),
            display_name="Demo",
            password_hash=hash_password(password),
            is_owner=True,
        )
        db.add(user)
        db.flush()
        profile = new_profile(user)
        db.add(profile)
        add_starter_exercises(db, user)
        db.commit()
        today = dt.datetime.now(ZoneInfo(profile.timezone)).date()
        report = import_files(db, user, demo_files(today, weeks), dry_run=False)
    for problem in report.errors[:5]:
        print(f"{problem['file']} line {problem['line']}: {problem['message']}", file=sys.stderr)
    if report.error_count:
        return 1
    added = sum(t.added for t in report.tables.values())
    print(f"Made {added} records over {weeks} weeks for {username}. Sign in to look around.")
    return 0

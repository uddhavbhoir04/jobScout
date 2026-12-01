"""Email normalisation + validation (syntax, optional MX lookup), and the dedupe key."""
import functools
import hashlib
import re

_LOCAL = r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*"
_DOMAIN = r"(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}"
_EMAIL = re.compile(rf"^{_LOCAL}@{_DOMAIN}$")


def normalize_email(raw) -> str:
    e = str(raw or "").strip()
    e = re.sub(r"^mailto:", "", e, flags=re.I)
    e = re.sub(r"^[<(\"']+|[>)\"',;.]+$", "", e)
    return re.sub(r"\s+", "", e).lower()  # OCR often inserts spaces ("john. doe@x.com")


@functools.lru_cache(maxsize=2048)
def _has_mx(domain: str) -> bool:
    try:
        import dns.resolver

        return len(dns.resolver.resolve(domain, "MX", lifetime=5)) > 0
    except Exception:
        return False


def validate_email(raw, check_mx: bool = False) -> tuple[str, bool, str | None]:
    """(normalised email, valid, error)."""
    email = normalize_email(raw)
    if not email:
        return email, False, "Missing email"
    if len(email) > 254 or not _EMAIL.match(email) or len(email.split("@")[0]) > 64:
        return email, False, "Invalid email format"
    if check_mx and not _has_mx(email.split("@")[1]):
        return email, False, "Email domain has no mail server (MX)"
    return email, True, None


def _norm(v) -> str:
    return re.sub(r"\s+", " ", str(v or "").strip().lower())


def dedupe_key(email: str, company: str, title: str) -> str:
    """Same recruiter email + company + title = the same application: never stored or sent twice."""
    return hashlib.sha256(f"{_norm(email)}|{_norm(company)}|{_norm(title)}".encode()).hexdigest()

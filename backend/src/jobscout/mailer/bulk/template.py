"""Fill the bulk template for one recipient.

Placeholders (case-insensitive): {{Name}} {{Title}} {{Company}} {{SNo}} {{Email}}
{{SenderName}} {{SenderPhone}} {{SenderEmail}}
"""
import html as _html
import re
from dataclasses import dataclass

PLACEHOLDERS = ["Name", "Title", "Company", "SNo", "Email", "SenderName", "SenderPhone", "SenderEmail"]
FALLBACKS = {"name": "Hiring Manager", "title": "open", "company": "your company"}

DEFAULT_SUBJECT = "Application for {{Title}} position at {{Company}}"
DEFAULT_BODY_HTML = """<p>Dear {{Name}},</p>
<p>I'm writing to express my interest in the <strong>{{Title}}</strong> role at <strong>{{Company}}</strong>.</p>
<p>[Two or three lines about your experience, your main skills and a project you're proud of.]</p>
<p>Please find my resume attached. I'd appreciate the opportunity to discuss how I can contribute to your team.</p>
<p>Best regards,<br>{{SenderName}}<br>{{SenderPhone}}<br><a href="mailto:{{SenderEmail}}">{{SenderEmail}}</a></p>
<p style="color:#888;font-size:12px">If you'd prefer not to receive emails from me, just reply "unsubscribe" and I won't contact you again.</p>"""

_TOKEN = re.compile(r"\{\{\s*([A-Za-z]+)\s*\}\}")


@dataclass
class Sender:
    name: str = ""
    phone: str = ""
    email: str = ""


@dataclass
class Rendered:
    subject: str
    html: str
    text: str
    warnings: list[str]


def html_to_text(s: str) -> str:
    s = str(s or "").replace("\r", "")
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</(p|div|h[1-6]|li|tr)>", "\n\n", s, flags=re.I)
    s = re.sub(r"<li[^>]*>", "- ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = _html.unescape(s).replace("\xa0", " ")
    s = re.sub(r"[ \t]+\n", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def _values(r: dict, sender: Sender) -> dict[str, str]:
    return {
        "name": (r.get("name") or "").strip() or FALLBACKS["name"],
        "title": (r.get("title") or "").strip() or FALLBACKS["title"],
        "company": (r.get("company") or "").strip() or FALLBACKS["company"],
        "sno": str(r.get("sno") or ""),
        "email": r.get("email") or "",
        "sendername": sender.name or "",
        "senderphone": sender.phone or "",
        "senderemail": sender.email or "",
    }


def _fill(s: str, values: dict[str, str], as_html: bool, unknown: set[str]) -> str:
    def repl(m):
        key = m.group(1)
        v = values.get(key.lower())
        if v is None:
            unknown.add(key)
            return ""
        return _html.escape(v, quote=True) if as_html else v

    return _TOKEN.sub(repl, str(s or ""))


def render(subject: str, body_html: str, body_text: str, recipient: dict, sender: Sender) -> Rendered:
    values = _values(recipient, sender)
    unknown: set[str] = set()
    subj = re.sub(r"\s+", " ", _fill(subject, values, False, unknown)).strip()
    html_out = _fill(body_html, values, True, unknown)
    text_out = _fill(body_text, values, False, unknown) if (body_text or "").strip() else html_to_text(html_out)
    warnings = [f'Missing {f}; using "{FALLBACKS[f]}"' for f in ("name", "title", "company")
                if not (recipient.get(f) or "").strip()]
    if unknown:
        warnings.append("Unknown placeholders removed: " + ", ".join(f"{{{{{u}}}}}" for u in sorted(unknown)))
    if not sender.name:
        warnings.append("Sender name is not set (Settings → Gmail)")
    return Rendered(subj, html_out, text_out, warnings)

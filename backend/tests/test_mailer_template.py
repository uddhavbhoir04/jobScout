"""Bulk mailer template rendering."""
from jobscout.mailer.bulk.template import Sender, html_to_text, render


def test_placeholders_fallbacks_and_escaping():
    out = render("Application for {{ title }} at {{Company}}", "<p>Dear {{Name}},</p><p>{{Oops}}{{SenderName}} {{SenderPhone}}</p>", "",
                 {"name": "<b>Sam</b>", "title": "", "company": "Acme & Co", "email": "s@a.io"},
                 Sender(name="Alex", phone="+91 1", email="me@gmail.com"))
    assert out.subject == "Application for open at Acme & Co"
    assert "Dear &lt;b&gt;Sam&lt;/b&gt;," in out.html and "{{" not in out.html
    assert "Alex +91 1" in out.text and "Dear <b>Sam</b>," in out.text
    assert any("Missing title" in w for w in out.warnings)
    assert any("{{Oops}}" in w for w in out.warnings)


def test_missing_name_uses_hiring_manager_and_sender_warning():
    out = render("Hi", "<p>Dear {{Name}}</p>", "", {"email": "x@y.io"}, Sender())
    assert "Hiring Manager" in out.html
    assert any("Sender name" in w for w in out.warnings)


def test_html_to_text():
    assert html_to_text("<p>A&amp;B</p><ul><li>one</li><li>two</li></ul>Line<br>break") == "A&B\n\n- one\n\n- two\n\nLine\nbreak"

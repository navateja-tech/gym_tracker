from __future__ import annotations

import smtplib
from email.message import EmailMessage

import httpx
from fastapi import HTTPException, status

from app.core.config import get_settings


def send_password_reset_email(to_email: str, reset_url: str) -> None:
    """Send a real password reset email using configured provider. Never simulates success."""
    settings = get_settings()

    if not settings.email_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Password reset email delivery is not configured on this server. "
                "Set EMAIL_PROVIDER (resend or smtp) and credentials in backend environment variables."
            ),
        )

    subject = "Reset your Gym Tracker password"
    body = (
        f"You requested a password reset for your Personal Gym Tracker account.\n\n"
        f"Reset link (expires in 1 hour):\n{reset_url}\n\n"
        f"If you did not request this, you can safely ignore this email."
    )

    if settings.EMAIL_PROVIDER == "resend":
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {settings.RESEND_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "from": settings.SMTP_FROM_EMAIL,
                "to": [to_email],
                "subject": subject,
                "text": body,
            },
            timeout=15.0,
        )
        if response.status_code >= 400:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to send password reset email via configured provider.",
            )
        return

    if settings.EMAIL_PROVIDER == "smtp":
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_FROM_EMAIL
        msg["To"] = to_email
        msg.set_content(body)
        try:
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as server:
                if settings.SMTP_USE_TLS:
                    server.starttls()
                if settings.SMTP_USERNAME:
                    server.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                server.send_message(msg)
        except OSError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to send password reset email via SMTP.",
            ) from exc

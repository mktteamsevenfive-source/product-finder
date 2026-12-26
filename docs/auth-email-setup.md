# Supabase Auth email setup

> Google OAuth is the primary sign-in method for this application. SMTP magic
> links are an optional fallback and are not required for normal sign-in.

This application uses Supabase Auth magic links. Auth email is delivered by the
SMTP provider configured in Supabase; the application does not need a Resend API
key or SMTP password in `.env.local`.

## 1. Configure Resend

1. Add and verify the sending domain in Resend.
2. Create an API key for SMTP delivery.
3. Use a sender such as `Product Finder <no-reply@auth.example.com>`.
4. Add the DNS records shown by Resend, including SPF and DKIM. Add DMARC for the
   sending domain as well.

Resend SMTP values:

```text
Host: smtp.resend.com
Port: 465 (TLS) or 587 (STARTTLS)
Username: resend
Password: <Resend API key>
```

## 2. Configure Supabase

Open the project dashboard and go to:

```text
Authentication > Emails > SMTP Settings
```

Enable custom SMTP and enter the Resend values. Do not put the SMTP password in
the repository.

Then configure:

- `Authentication > URL Configuration`: set the deployed site URL and add the
  deployed `/auth/confirm` URL to Redirect URLs.
- `Authentication > Rate Limits`: raise the email limit from the custom-SMTP
  default only as high as the application needs.
- `Authentication > Attack Protection`: enable CAPTCHA before opening sign-in to
  a large or public audience.

## 3. Enable application auth

After a test magic link arrives and redirects correctly, set this in the deployed
environment and `.env.local` when local auth is required:

```dotenv
AUTH_ENABLED=true
```

Restart the Next.js server after changing the environment variable.

## 4. Verify

1. Confirm the email exists in `public.app_users` with
   `working_status = 'permanent'`.
2. Request a link from `/login`.
3. Confirm the email arrives and `/auth/confirm` returns to the home page.
4. Confirm an email not in `app_users` is rejected without sending a message.

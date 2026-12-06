# Meta WhatsApp Cloud API Setup Guide (`clinic_prescription_pdf`)

This guide explains how to configure **Meta WhatsApp Cloud API** for automated e-Prescription PDF delivery and live delivery receipts (`Sent ✓`, `Delivered ✓✓`, `Read ✓✓`).

---

## 1. Meta Business Manager & System User Token

1. Go to [Meta for Developers](https://developers.facebook.com/) and create an App of type **Business**.
2. Add the **WhatsApp** product to the app.
3. In **WhatsApp -> API Setup**, note:
   - **Phone Number ID** (`WHATSAPP_PHONE_NUMBER_ID`)
   - **WhatsApp Business Account ID** (`WHATSAPP_BUSINESS_ACCOUNT_ID`)
4. Under **Meta Business Settings -> Users -> System Users**:
   - Create an Admin System User, assign your WhatsApp Business Account (`Full Control`), and generate a **Permanent Access Token** (`whatsapp_business_messaging`, `whatsapp_business_management`).
   - Save this as `WHATSAPP_ACCESS_TOKEN`.
5. Under **App Settings -> Basic**, copy your **App Secret** and save it as `WHATSAPP_APP_SECRET` (used to validate `X-Hub-Signature-256` on webhooks).

---

## 2. Create & Approve Utility Message Template

In **Meta WhatsApp Manager -> Message Templates -> Create Template**:

- **Category:** `Utility`
- **Template Name:** `clinic_prescription_pdf` (must match `WHATSAPP_RX_TEMPLATE_NAME`)
- **Language:** `English` (`en`, must match `WHATSAPP_RX_TEMPLATE_LANG`)
- **Header:** `Media` -> **`Document`** (PDF attachment uploaded at send time via Meta `/media` API)
- **Body Text:**
  ```text
  Hello {{1}},

  Your digital prescription from {{2}} at {{3}} is attached above as a PDF.
  Follow-up / Next Visit: {{4}}

  Please keep this prescription for your medical records.
  ```
- **Body Variable Mapping (sent automatically by `WhatsAppCloudService`):**
  - `{{1}}`: Patient Full Name
  - `{{2}}`: Doctor Name
  - `{{3}}`: Clinic Name
  - `{{4}}`: Follow-up Date (`YYYY-MM-DD`) or `"As advised"`
- **Sample Values for Meta Review:**
  - Header: upload any sample A4 clinic prescription PDF
  - `{{1}}`: `Rohan Deshmukh`
  - `{{2}}`: `Dr. Arjun Mehta`
  - `{{3}}`: `ArogyaCare Multispeciality Clinic`
  - `{{4}}`: `2026-12-20`

Submit for review (Utility templates are typically approved within minutes).

---

## 3. Configure Webhooks for Live Delivery Ticks & 24h Window

1. In **Meta App Dashboard -> WhatsApp -> Configuration -> Webhook**, click **Edit**:
   - **Callback URL:** `https://<your-render-domain>/api/webhooks/whatsapp`
   - **Verify Token:** value of `WHATSAPP_VERIFY_TOKEN` in Render Environment
2. Click **Verify and Save** (`GET /api/webhooks/whatsapp` automatically echoes `hub.challenge`).
3. Under **Webhook Fields**, subscribe to:
   - `messages` (delivers both `statuses` ticks `sent`/`delivered`/`read`/`failed` and inbound `messages` to open the 24-hour Customer Service Window).

---

## 4. Environment Variables Checklist (Render / `.env`)

| Variable | Example / Notes |
| :--- | :--- |
| `WHATSAPP_GRAPH_VERSION` | `v21.0` |
| `WHATSAPP_ACCESS_TOKEN` | Permanent System User token |
| `WHATSAPP_PHONE_NUMBER_ID` | Numeric Phone Number ID from Meta API Setup |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Numeric WABA ID |
| `WHATSAPP_VERIFY_TOKEN` | Random secret string matching Meta Webhook config |
| `WHATSAPP_APP_SECRET` | Meta App Secret for `X-Hub-Signature-256` verification |
| `WHATSAPP_RX_TEMPLATE_NAME` | `clinic_prescription_pdf` |
| `WHATSAPP_RX_TEMPLATE_LANG` | `en` |
| `WHATSAPP_USE_SESSION_IF_OPEN` | `false` (set `true` to send direct `document` message if patient messaged within 24h) |

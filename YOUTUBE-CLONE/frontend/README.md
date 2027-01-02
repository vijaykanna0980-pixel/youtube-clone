# React + Vite

## GitHub Pages preview

The repository deploys the Vite frontend to GitHub Pages through the
`Deploy frontend to GitHub Pages` workflow on pushes to `main`. In repository
settings, set **Pages → Build and deployment → Source** to **GitHub Actions**.

The published site is a static frontend preview only. GitHub Pages does not run
the Node backend, so API-dependent features require a separately hosted backend.
The GitHub Actions workflow builds the frontend with
`VITE_API_ORIGIN=https://youtube-clone-3-dnhm.onrender.com`. Firebase web
configuration can be supplied as
Actions variables named `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
`VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID`; these four values are
required for Authentication. `VITE_FIREBASE_STORAGE_BUCKET` and
`VITE_FIREBASE_MESSAGING_SENDER_ID` are optional. Without the required Firebase
web settings, the app still loads, but sign-in and registration are unavailable.

## Vercel frontend

Import the repository into Vercel and set the project Root Directory to
`YOUTUBE-CLONE/frontend`. Vercel detects the Vite app, and
`vercel.json` supports client-side routes. Set `VITE_API_ORIGIN` to
`https://youtube-clone-3-dnhm.onrender.com` and add the required `VITE_FIREBASE_*`
web settings in Vercel project environment variables before deploying. This
deploys only the frontend; backend features require a separately hosted API.

## Render frontend

The root `render.yaml` defines the frontend as a Render Static Site with a
React Router fallback rewrite and sets `VITE_API_ORIGIN` to
`https://youtube-clone-3-dnhm.onrender.com`. Create or sync a Render Blueprint
from the repository to apply this configuration and provide the Firebase web
settings.
The frontend is a static build and must not run `npm start` as a Web Service.

## Backend on Vercel

The Express API can be deployed as a separate Vercel project. Set its Root
Directory to `YOUTUBE-CLONE/frontend/backend` in this repository, or leave the
Root Directory at the repository root when deploying the standalone backend
repository. Vercel detects the exported Express app in `backend/server.js`, so
no custom `vercel.json`, Build Command, or Output Directory is needed. Add
`MONGO_URI` in the Vercel project's environment variables and redeploy. `GET /`
is a health response; `GET /api/videos` requires a working MongoDB connection.

Vercel's function filesystem is not persistent, so video uploads are disabled
there until persistent object storage is configured. Existing videos must be
moved to object storage for playback. WebSocket-based meetings also require a
separate host that supports persistent WebSocket connections.

## MongoDB Atlas and Render

MongoDB Atlas is the hosted database; MongoDB Compass is only a desktop client.
Create an Atlas cluster and database user, then copy the Node.js connection URI
from **Connect → Drivers**. Put it in the backend host's `MONGO_URI` environment
variable, replacing the URI's username and password with the database user's
credentials. URL-encode special characters in the username or password if you
edit the URI manually. Do not put the URI in frontend variables or commit it to
GitHub. Allow the host's outbound IP addresses in Atlas **Network Access**.

The root `render.yaml` configures a Render web service with backend root
directory `YOUTUBE-CLONE/frontend/backend`, build command `npm ci`, and start
command `npm start`. Create the service from the Blueprint and fill in the
prompted `MONGO_URI` and `FRONTEND_ORIGIN` values. Set `FRONTEND_ORIGIN` to the
exact deployed frontend origin. For Vercel, use the backend directory as the
Root Directory and add the same environment variables in project settings;
leave the build command unset.

For Firebase-protected API routes, also set `FIREBASE_SERVICE_ACCOUNT_JSON` to
the Firebase Admin service-account JSON in the host's private environment
settings. Never commit the service-account JSON. Render's local upload directory
is ephemeral unless backed by persistent storage; use object storage for video
files that must survive restarts or redeployments.

## Comment translations

The comment translation feature sends requests from the frontend to the backend
at `/api/translate`. The backend first uses a LibreTranslate-compatible service
at `http://localhost:5001/translate` by default, or the `/translate` endpoint
configured with `TRANSLATION_API_URL`. Set `TRANSLATION_API_KEY` when that
provider requires it; the backend sends the key only to the provider. If the
primary provider is unavailable, the backend falls back to MyMemory for comments
up to 500 characters. That free fallback may have rate limits; configure a
reachable primary provider for longer comments or more reliable usage.

## Comment safety and moderation

The backend filters profanity (the optional comma-separated
`COMMENT_PROFANITY_WORDS` setting extends its default word list), blocks
external links and repeated-character/symbol spam, and prevents duplicate
comments from the same user on a video for 24 hours. Posting more than three
times in five minutes requires a one-use arithmetic CAPTCHA. Five failed
answers temporarily block further attempts for 15 minutes.

Edits preserve earlier text in comment history and use a version check to
reject simultaneous edits. Deleting a parent comment leaves a tombstone so
replies remain attached. Reports flag a comment for review; they do not
automatically delete it. Reports are unique per reporter and comment.

Admins can review reports with `GET /api/comment-reports?status=pending`,
review one with `PATCH /api/comment-reports/:reportId` and a JSON decision of
`approved`, `removed`, or `dismissed`, and inspect audit records at
`GET /api/comment-reports/moderation`. Moderation history is retained
separately from comments and reports.

Run the focused checks from `frontend/backend` with
`npm run test:comment-moderation`.

## Subscription downloads

Signed-in users can start a video download from its Watch page and review the
audit history and current allowance at `/profile/downloads`. Daily limits reset
at 00:00 UTC:

| Plan | Downloads per day |
| --- | ---: |
| Free | 1 |
| Bronze | 3 |
| Silver | 5 |
| Gold | 10 |

The authenticated `GET /api/downloads` endpoint returns the user's download
history and quota. `POST /api/downloads/:videoId` validates the video and quota
before reserving a download. The same video can be downloaded again while
daily quota remains; each successful transfer uses one download. Attempts
blocked by the daily quota are recorded as rejected and appear in My Downloads.
Download records include transfer status and request audit details.

Administrators can still manage subscriptions through
`PATCH /api/users/subscription`; manual UPI payment submissions are reviewed in
the admin page at `/admin/payments`.

## Subscription management and payments

The Plans page compares Free, Bronze, Silver, and Gold benefits and monthly,
quarterly, and yearly terms. Default monthly prices are Bronze ₹100, Silver
₹200, and Gold ₹300. Quarterly and yearly prices scale by 3 and 12 respectively;
set `SUBSCRIPTION_<PLAN>_<PERIOD>_PRICE_PAISE` to override any amount. Legacy
`RAZORPAY_<PLAN>_<PERIOD>_PRICE_PAISE` price variables remain supported.

Set `UPI_VPA` to the merchant's real UPI ID and `UPI_PAYEE_NAME` to its
registered name in the backend environment. The Plans page opens Google Pay
using a UPI intent on supported devices and also offers a generic UPI link.
Customers submit their UTR after payment; an administrator with a trusted login
must verify the actual bank/UPI receipt and approve it before membership is
activated. Never approve a reference based only on the customer's submission.
Direct UPI intents do not provide automatic payment confirmation.

Razorpay Checkout is also available when both `RAZORPAY_KEY_ID` and
`RAZORPAY_KEY_SECRET` are configured. Use Razorpay test-mode credentials while
testing; only the public key ID is returned to the frontend. The backend creates
the order and verifies the returned signature and captured payment before
activating the subscription. The UPI path remains available independently.

Paid subscriptions use calendar-month terms: one month, three months, or twelve
months. Upgrades start immediately and replace unused time on the previous
tier, same-plan renewals extend the current term, and paid downgrades are
scheduled for the current term's expiry. No recurring charge is created;
renewal is manual. The subscription dashboard at
`/profile/subscription` shows effective access, scheduled changes, validity,
invoice IDs, transaction details, and receipt-email delivery status. Expired
plans are treated as Free immediately and a background worker persists the
downgrade without altering user history.

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and
optionally `SUPPORT_EMAIL` to deliver invoice and payment receipt emails.
Without SMTP configuration, the verified subscription is still activated and
the dashboard reports that email delivery is not configured. Set a stable,
private `MEDIA_ACCESS_SECRET` for signed premium playback links when deploying
multiple backend instances; the development fallback changes on restart.

## Login security and appearance

The backend runs on Node.js 24, which is required for Firebase Admin and its
authentication dependencies as well as the offline GeoIP database.
Successful Firebase sign-ins are checked by the backend. A browser/device,
public IP address, or approximate GeoIP location that is not already trusted
must pass email verification before protected API routes are available. Sign-in
sends a Firebase-managed email sign-in link; clicking it verifies the address
and completes sign-in. New accounts are created when the link is used. Trusted
browser sessions can be restored without requesting a new link, and successful
verification trusts that browser for 30 days by default.

Enable **Email/Password** and **Email link (passwordless sign-in)** in Firebase
Authentication. Add the deployed frontend host (for example,
`youtube-clone-11.onrender.com`) to Authentication **Settings → Authorized
domains**; add `localhost` for local development if needed. The frontend first uses Firebase Authentication's `sendSignInLinkToEmail` for
passwordless sign-in. If the link cannot be used, the login page offers an
email-code fallback for existing Firebase accounts. The backend sends that
code through SMTP and exchanges a verified code for a Firebase custom-token
session. The fallback requires `FIREBASE_SERVICE_ACCOUNT_JSON` and the SMTP
settings below in the backend host environment. Firebase email-link sign-in
still uses Firebase's built-in email delivery quota; SMTP does not change that
quota. If the link is opened on another device, the user must enter the email
address that received it.

SMTP settings belong in the backend environment, not the frontend or Firebase
web configuration. For Gmail SMTP use
`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, the full Gmail address for both
`SMTP_USER` and `SMTP_FROM`, and a Google App Password for `SMTP_PASS` (not the
regular account password). Spaces copied from Google are removed automatically.
Enable 2-Step Verification before creating an App Password in Google Account
security settings. Set these variables only in the backend's Render environment.
Never commit or share the app password.
The security settings page at `/profile/security` shows recent login events,
approximate IP-based location, and trusted devices, and lets the user revoke
devices. Device trust is stored in an HTTP-only cookie and can be removed from
the account page. Configure `LOGIN_TRUST_DAYS` (1-365) and
`LOGIN_OTP_TTL_MINUTES` (5-30) in `backend/.env` to change the defaults.
Location lookup uses the backend's offline GeoIP database; no IP lookup is
sent to an external geolocation service. City/state data may be unavailable
for private or unrecognized IP addresses.

Theme preference is saved on the user profile. Automatic mode selects light
theme for sign-ins from 5:00 AM inclusive to 12:00 PM exclusive India Standard
Time, and dark theme at other times. A manually selected light or dark theme
persists across later logins and devices until automatic mode is selected
again.

Videos may be marked premium during upload and assigned a minimum plan.
Premium metadata and source files are withheld from public listing responses;
playback uses short-lived signed links and rechecks the subscriber's current
entitlement. Direct `/uploads` access to premium source files is blocked.
Download requests enforce both the required membership and plan quality cap.
Downloads keep the existing UTC daily quota and audit history.

Set `FRONTEND_ORIGIN` to the exact frontend origin when deploying; multiple
allowed origins may be comma-separated. In non-production mode, the backend
also accepts the `localhost`/`127.0.0.1` loopback equivalent to avoid browser
origin mismatches. If the backend is behind a trusted reverse proxy, set
`TRUST_PROXY` to its hop count so login IP auditing uses the client address
rather than the proxy address.

The backend installs portable FFmpeg and FFprobe binaries for video processing.
Set `FFMPEG_PATH` and `FFPROBE_PATH` only if you want to use custom executable
paths. Uploads are transcoded into renditions up to 1080p, without upscaling
beyond the source resolution. The player quality selector and in-player
Download control use the available renditions. To prepare older uploaded
videos, run `npm run transcode:existing` from `frontend/backend` after setting
the database connection in `backend/.env`.

## AI Sound Studio

The signed-in AI Sound Studio at `/studio` can generate music, sound effects,
and voice narration with selectable ElevenLabs models. Set `ELEVENLABS_API_KEY`
in `backend/.env`; the key is used only by the backend and must not be added to
a `VITE_` variable. Restart the backend after configuring it. The studio
requests available premade voices from ElevenLabs and returns generated MP3
audio for preview or download. Prompts and scripts are sent to ElevenLabs, whose
usage may incur charges. Generated audio is not stored by PlayTime.

## Watch Later and video details

Save a video from its Watch page using **Watch later**. The personal list is
stored in the current browser and is separated by signed-in account; it is not
synced across devices. The Watch page keeps the title visible and collapses
creator, view, date, and description details until **Show details** is selected.

## Custom video player

The Watch page uses the built-in HTML5 media element with custom controls.
Playback position is saved in browser storage every five seconds and restored
when the video is reopened. Completion status is also saved per video in that
browser. A video is marked complete at 90% watched; callers can override this
threshold through the `completionThreshold` prop. Controls
include timeline previews, buffered and played progress, captions/subtitles
when the video record supplies tracks, playback rate, volume, seek, PiP,
theater/fullscreen, keyboard shortcuts, and a cancellable 10-second next-video
countdown. The settings menu also offers a sleep timer, looping, and a saved
autoplay preference. Timed annotations are shown when supplied by the video
record; the toggle is unavailable for videos without annotation data.

## Video meetings

Signed-in users can create or join calls at `/call`. Room signaling uses an
authenticated WebSocket endpoint (`/ws/calls`); `FRONTEND_ORIGIN` must exactly
match the frontend origin. Set `CALL_MAX_PARTICIPANTS` to a value from 2 to 16
(default 8). The deployed frontend uses
`https://youtube-clone-3-dnhm.onrender.com` as `VITE_API_ORIGIN`; the meeting
client selects `ws:` or `wss:` accordingly. Set
Calls include multiple public STUN servers by default. Some networks require a
TURN relay; set `VITE_RTC_ICE_SERVERS` to a JSON array of WebRTC ICE server
objects to use your own STUN/TURN service, for example
`[{"urls":"turn:turn.example.com:3478","username":"user","credential":"short-lived-credential"}]`.
Vite client variables are public in the built JavaScript, so only use
short-lived TURN credentials here.

Media is exchanged peer-to-peer with browser WebRTC (DTLS-SRTP); the backend
relays call setup and chat but does not record or receive media. Group calls
use a peer mesh, so each participant's bandwidth and device load increase with
the number of peers. Camera capture defaults to 720p at up to 30 fps; callers
can select 720p for clarity or 360p for smoother video on slower devices and
connections. The sender adjusts video bitrate for connection quality and group
size. Camera and microphone permission denial does not prevent joining; media
can be enabled later, and available input devices can be changed during a call.
Mobile layouts provide a swipeable control bar, a mirrored front-camera preview,
and the native share sheet for meeting invites. In-call chat file sharing is
limited to 32 KB and safe image, PDF, or plain-text types. Room state is held
in memory and ends when all participants leave or the backend restarts.

For phone testing, the frontend and backend must be reachable from the phone.
Set `VITE_API_ORIGIN` to `https://youtube-clone-3-dnhm.onrender.com` and set
`FRONTEND_ORIGIN` in `backend/.env` to the exact frontend origin. `getUserMedia`
requires a secure context, so access the frontend over HTTPS/WSS; a LAN
`http://<computer-ip>`
address will not grant camera or microphone access in mobile browsers. Configure
TURN servers for mobile networks or Wi-Fi that block direct peer connectivity.
For larger or stricter deployments, use an SFU with application-level
end-to-end encryption. The current implementation does not record calls or
persist chat history.

For local Wi-Fi browsing, start the app with `npm run dev`, find the computer's
IPv4 address (for example with `ipconfig` on Windows), and open
`http://<computer-ip>:5173` on the phone while both devices use the same
network. The Vite dev server listens on the network and the backend allows the
computer's private LAN address in development. Allow Node.js through Windows
Defender Firewall on private networks if prompted. This HTTP setup supports
the site, but video calls still need HTTPS for phone camera/microphone access.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.

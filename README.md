# Answer Lens

Read an existing answer at a different length or technical depth, in a separate
OpenClaw session sidebar. The original answer and conversation history stay unchanged.
Answer Lens leaves the standard trailing model and context bar out of both
**Original** and the text sent for rewriting or translation.

Choose **Answer Lens** under a saved answer (or in its **…** menu) to stay
on that answer as new replies arrive. Once OpenClaw offers this action, the
wide header button disappears. Choose **Answer Lens: Follow latest** in the
session menu to follow new replies. On clients without per-message actions,
use **Answer Lens** in the conversation header instead.

The reading appears under two
compact length/depth sliders. Releasing a slider generates a reading; **Original**
restores the source immediately. Short/plain are on the left; full/technical on the right.
A grey checkmark means the reading is ready. Hover over it for the reading type
and model. A red ring replaces it while busy. In narrow panels the sliders
move below the buttons.

When following new replies, the panel shows the latest completed assistant answer in the
current discussion, retaining your live length/depth choice for new answers.
Unchanged history events do not reset a reading or trigger another rewrite.
Open **Reading settings** with the gear next to **Original**. Choose an
**Output language** or keep **Same as original**.
**Personal instructions** are optional (up to 500 characters), for example
“Use short sentences and keep technical terms in English.” Expand **Rewrite model**
to search the available models, or leave it on **Automatic**. Choose **Apply** at
the bottom to save all edits together. **Cancel** or closing the panel discards
unapplied changes. Even Full + Source wording
can now translate or restyle an answer. Translation and rewriting share one
model request. These are instructions to the model, not guarantees of accuracy.

Preferences are stored in this browser for this Control UI, not in the chat.
Anyone sharing the browser profile could see them. They are sent with rewrites
to the chosen model, including when following new answers. Do not enter secrets.
**Original** shows the unchanged source immediately, without erasing preferences.
Apply again or move a slider to resume. **Reset** under **Language & style** clears
only the language and instructions. Choose **Apply** to confirm.

Browser-local **startup defaults** for length, depth and touch gestures
apply on the next opening, without changing the current reading.
The built-in defaults mirror the source unchanged, with touch gestures enabled.

Touch instructions live in **Reading settings**. Pinch within the reading
(in = shorter, out = fuller) or swipe horizontally
(left = plain, right = technical). One finished gesture moves one step and generates
at most one reading; tiny/cancelled gestures do nothing. Vertical scrolling stays
native. Pinch zoom is reserved for Answer Lens inside the reading when gestures
are enabled; disable the gesture default and reopen for native browser zoom.
Links, code blocks and tables are excluded. Touchscreen support is browser-dependent;
trackpad pinch is not intercepted. Sliders remain available.

## Install from ClawHub

Review the requested permissions before accepting them. Answer Lens calls
Gateway methods as the signed-in user to read answers and list models.
It uses isolated model completions for rewrites.

```sh
openclaw plugins install clawhub:@pollybot13/answer-lens@0.3.1 --accept-capabilities
openclaw plugins enable answer-lens
```

Native plugin UI runs trusted JavaScript inside the Control UI. Use a Control UI
served by the same Gateway over HTTPS or trusted loopback. OpenClaw owns plugin
loading, access controls, native panels, and model credentials.

Enable **Settings → Labs → Custom plugin UI** for native panels.
The header shortcut works without per-message actions. Opening a specific answer
requires [OpenClaw #229819](https://github.com/openclaw/openclaw/pull/229819),
available in 2026.12.24-beta.1 and absent from stable 2026.12.22.

## Behavior and limits

- Inference runs after a slider release or completed gesture, and for new completed
  answers while an adjusted reading/default is active, through the **default agent's
  configured isolated runtime**, not necessarily the agent owning the source.
  Applying language, instruction and model changes together generates at most one
  reading. On hosts with utility-model routing, rewrites follow the host utility model by default.
  The picker reads available models from session-scoped `models.list`, subject to
  the plugin override permission and both model allowlists. Explicit selections
  are checked again before inference. Without discovery, Automatic remains usable.
- There is no transcript replacement, token streaming, channel delivery, or agent
  tool registration. Defaults are browser-local; reading variants remain view-local.
- Rewrites require write access to the source conversation. Incognito transforms
  are not supported. Source reads use the signed-in caller's history access.
- The source must be a completed assistant answer with a persisted identity, at
  most 32,000 characters. Commentary, thinking/tool-only output, and truncated
  answers are excluded. Follow latest uses the most recent eligible answer in the recent history window.
- Each rewrite uses the original source, never another rewrite. Source revision
  and session identity are checked before and after inference. Revoked access,
  changed sources, disconnects, and obsolete UI requests cannot publish a result.
- Requests have a 25-second deadline, within the host UI's 30-second RPC limit.
  Slow model calls fail visibly; retry explicitly. Restoring Original or changing
  settings discards pending presentation, but does not claim to cancel the model.
- The plugin supplies no tools. The SDK's isolated-runtime contract notes that
  Agents API runtimes can retain service-owned helpers; it does not guarantee
  universal zero-tool execution for that runtime.
- Rendered Markdown is sanitized, with no embedded images, scripts, or remote
  resource loading. Reading variants are view-local and disappear when disposed.

## Build from source

Use Node 24 and pnpm 11.0.5. The stable OpenClaw SDK is pinned only as a
development dependency for reproducibility, not as an exact host requirement;
the plugin no longer needs to live inside an OpenClaw source checkout.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm build
node scripts/check-language.mjs
node scripts/check-actions.mjs
node scripts/package.mjs /path/to/new-package-directory
cd /path/to/new-package-directory
npm pack
```

The repository carries the Solid web/signals patches used by the original build.
The package step rebuilds the browser UI, bundles the backend, and includes only
runtime files, documentation and license notices. It declares no install scripts
or runtime package dependencies. Browser assets are content-addressed.

## Provenance

Extracted from the Answer Lens plugin originally developed in an OpenClaw source
checkout (initial implementation commit `e1093d33e72a19b93ba6ea9a06bcaea4509258f4`),
with subsequent standalone improvements to the reading controls, rewrite
prompts, language settings and gestures.

MIT licensed; see LICENSE and THIRD_PARTY_NOTICES.md.

## Compatibility policy

A plugin release is not required for every OpenClaw release. Validate new host
releases; publish a plugin update when its behavior or SDK requirements change,
or an incompatibility needs fixing. Keep the minimum supported stable version
unless a newly used API requires raising it. Future releases are not automatically
proven compatible merely because they satisfy the declared range.

`openclaw.build.openclawVersion` records the actual SDK used for the last build;
it is not an install constraint.

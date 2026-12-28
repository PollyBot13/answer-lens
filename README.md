# Answer Lens

**Good answer, but too much to read?** Open it in Answer Lens. Slide toward **Short** for the gist or **Plain** for less jargon. Your original chat stays untouched.

[▶ Watch the 25-second demo with narration and captions](https://cdn.jsdelivr.net/gh/PollyBot13/answer-lens@v0.3.2/docs/Answer-Lens.mp4)

## Try it

1. Choose **Answer Lens** under a reply or in its **…** menu. On older versions, use the button above the chat.
2. Move either slider and release it. You can also choose another language in **Reading settings**.
3. Select **Original** to compare the two versions.

Want to keep reading new replies this way? Choose **Answer Lens: Follow latest** in the session menu.

## Install from ClawHub

Enable **Settings → Labs → Custom plugin UI** in OpenClaw. Use the Control UI served by your Gateway over HTTPS or trusted loopback.

Review permissions before installing. The plugin runs JavaScript in your Control UI, reads answers and lists models with your permissions, and sends the selected answer and your reading preferences to the model for each rewrite. Model usage may incur costs.

```sh
openclaw plugins install clawhub:@pollybot13/answer-lens@0.3.2 --accept-capabilities
openclaw plugins enable answer-lens
```

Rewrites require write access to the chat and don’t work in incognito sessions. Check important details against the original.

[Reading settings, gestures, compatibility and build instructions](https://github.com/PollyBot13/answer-lens/blob/v0.3.2/docs/guide.md)

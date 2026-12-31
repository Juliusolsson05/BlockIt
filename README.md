# BlockIt

A Chrome extension that keeps only what is worth your time on YouTube. You describe what you
want in plain words, and a small AI model on your own computer hides the rest. X is in progress.

- Hides videos that do not fit your rule, judged by title and thumbnail
- Removes Shorts, videos under 10 minutes and suggestions beside a video
- Leaving a video takes 10 seconds
- Turning BlockIt off takes a 20-second hold

Nothing you see is sent to an AI service. The model runs on your graphics card through WebGPU.

## Install

Needs Chrome 137 or newer and Node 20 or newer.

```bash
npm install
npm run build
```

Open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and pick the `extension` folder.

## Check a change

```bash
npm test        # how rules are understood
npm run bench   # accuracy on 300 labelled videos, in real Chrome
npm run live    # what it shows and hides on YouTube right now
```

## Model

Uses MobileCLIP-S0 by Apple, for non-commercial research use only.
See [extension/models/NOTICE](extension/models/NOTICE) and [LICENSE](extension/models/LICENSE).

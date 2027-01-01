# BlockIt

A Chrome extension that keeps only what is worth your time on YouTube and X. You describe what
you want in plain words, and a language model on your own computer hides the rest.

- YouTube: hides videos that do not fit your rule, judged by title, plus Shorts and
  videos under 10 minutes
- X: hides posts that do not fit your rule, and ads
- Hides comments, trends, "Who to follow" and the list next to a video. You can turn that list
  back on, and then it only shows videos that fit your rule
- The main feed ends after 24 items
- Leaving a video takes 10 seconds
- Turning BlockIt off takes a 20-second hold

Nothing you see is sent to an AI service. The model runs on your graphics card through WebGPU.

## Install

Needs Chrome 137 or newer and Node 20 or newer.

```bash
npm install
npm run model   # 2.8 GB, once
npm run build
```

Open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and pick the `extension` folder.

## Check a change

```bash
npm test        # how a plan is applied
npm run bench   # accuracy on labelled rules, posts and videos, in real Chrome
npm run live    # what it shows and hides on YouTube right now
npm run feeds   # the feed limit, on stand-in pages
npm run hold    # the 20-second hold
npm run leave   # waits out the 10 seconds on a stand-in video page
```

## Model

Qwen3.5-4B by Alibaba's Qwen team, under the Apache 2.0 licence, run as a language model in Chrome.
`npm run model` downloads it (2.8 GB) from Hugging Face. See [NOTICE](extension/models/NOTICE).

It reads your sentence once and turns it into a plan: what to keep, what to hide, and what happens to
the rest. The settings window shows that plan. Every post then gets a plain yes-or-no question.

Smaller models were tried. On the same rules, 0.6B and 0.8B were no better than guessing and 2B often
misread the sentence.

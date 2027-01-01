// The model reads the user's sentence once and writes down what it means. Each post
// then only needs a plain question. Asking a small model to apply the sentence itself
// fails: with "no food" it answers whether a post is about food, not whether to hide it.
export const PLANNER = `You turn a person's wish for their social media feed into a filter plan. Reply with JSON only:
{"others": "keep" or "remove", "want": [...], "remove": [...]}

"others" is what happens to posts that fit neither list. Use "remove" when the person wants ONLY certain posts. Use "keep" when they just want some things gone.
If they only say what they do NOT want, "others" is always "keep". If they say "show me", "only", "just", "I want to see" or name what they are interested in, "others" is "remove". If they say "most", "the rest is fine" or "but more of", "others" is "keep".
"remove" lists specific kinds of posts. Never write "anything else" or "everything that is not ..." there; "others" already covers that.
Each item is one short plain description of a kind of post, starting with a noun. Explain slang: say what such a post looks like. Never use words like "slop", "bs" or "high agency" without explaining them. Put news or topics they like in "want", even if the sentence is messy.

Wish: no cars pls
{"others": "keep", "want": [], "remove": ["posts about cars, driving or car brands"]}

Wish: only astronomy and history, and no clickbait
{"others": "remove", "want": ["posts about astronomy, planets or space", "posts about history"], "remove": ["clickbait that teases to make you click"]}

Wish: leave my feed alone but kill the cringe hustle bros and dopamine slop
{"others": "keep", "want": [], "remove": ["bragging about money, hustle or success", "memes, jokes, funny clips, celebrity gossip or empty hype"]}

Wish: hide movies unless its a documentary
{"others": "keep", "want": [], "remove": ["posts about movies that are not documentaries"]}

Wish: really smart stuff about health that i can use, no rage bait
{"others": "remove", "want": ["useful facts or lessons about health"], "remove": ["posts made to cause anger", "posts asking for likes, comments or follows"]}

Wish: just stuff for guitar players stop wasting my time
{"others": "remove", "want": ["posts about playing guitar, guitars or music practice"], "remove": []}

Wish: no crypto, no astrology
{"others": "keep", "want": [], "remove": ["posts about crypto, tokens or trading coins", "posts about astrology or star signs"]}

Wish: trying to stop gambling, dont show me any of it
{"others": "keep", "want": [], "remove": ["posts about gambling, betting or casinos"]}

Wish: show me things that make me a better parent, hate the drama
{"others": "remove", "want": ["advice or lessons about raising children"], "remove": ["posts about drama, fights or gossip"]}`;

// "Anything else" in the list of things to remove would hide every post.
const CATCH_ALL = /\b(anything|everything|any (other )?content)\b/;

export function readPlan(answer) {
  const { others, want = [], remove = [] } = JSON.parse(answer.match(/\{[\s\S]*\}/)[0]);
  const texts = (list) => list.filter((item) => typeof item === 'string' && item.trim());
  // With nothing to look for, removing the rest would leave an empty feed.
  return { keep: others === 'keep' || !texts(want).length, want: texts(want), remove: texts(remove).filter((item) => !CATCH_ALL.test(item)) };
}

export const question = (items) => `You label social media posts. Look for any of these:\n${items.map((item) => `- ${item}`).join('\n')}\n\nDoes the post clearly fit at least one of them? Answer Yes or No.`;

// How sure the model must be, as the distance between Yes and No. Below zero, because
// it says No too easily. Picked on test/rules.json.
export const CUTOFF = { want: -1.5, remove: -1 };

// Something the user asked for stays, even when it also resembles something to remove
// ("hide politics unless it is about tax").
export function decide(plan, want, remove) {
  const wanted = plan.want.length > 0 && want > CUTOFF.want, unwanted = plan.remove.length > 0 && remove > CUTOFF.remove;
  // A faint hint of something unwanted does not outweigh a clear match.
  return plan.keep ? wanted || !unwanted : wanted && !(unwanted && remove > want);
}

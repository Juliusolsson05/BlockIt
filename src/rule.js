// Turns a plain-language rule into topics to show and topics to hide.
//
// Why not hand the sentence to the model: small models ignore "not". Measured on
// real titles, "no gaming" scored gaming videos as a good match. Separate topic
// lists fix that, and let the popup show the user how the rule was understood.

// A bare word is a weak query ("business" misses bookkeeping or negotiation),
// so common words expand to what people usually mean by them.
const GROUPS = {
  business: {
    match: /\b(business|entrepreneur\w*|startups?|founders?|productive|productivity|work|career)\b/,
    topics: ['business', 'startups', 'marketing', 'sales', 'investing', 'entrepreneurship', 'technology for work', 'money and finance', 'economics', 'productivity', 'career and work skills', 'leadership', 'accounting', 'software companies'],
  },
  slop: {
    match: /\b(slop|clickbait|junk|brainrot|brain rot|trash|unproductive|time ?wast\w*)\b/,
    topics: ['pranks', 'clickbait challenges', 'funny compilations', 'reaction videos', 'celebrity gossip'],
  },
  learning: { match: /\b(education\w*|learning|tutorials?|courses?)\b/, topics: ['education', 'a tutorial', 'a course', 'science'] },
  programming: { match: /\b(programming|coding|software|developers?|tech|technology|ai)\b/, topics: ['programming', 'software', 'artificial intelligence', 'technology'] },
  gossip: { match: /\b(gossip|celebrit\w+|drama)\b/, topics: ['celebrity gossip', 'celebrities', 'celebrity drama'] },
  gaming: { match: /\b(gaming|games?|gameplay)\b/, topics: ['gaming', 'video games', 'Minecraft'] },
  sports: { match: /\b(sports?|football|soccer|basketball)\b/, topics: ['sports', 'a match highlight'] },
};

// What a video could be about instead. Scores are relative: a video fits when it
// is closer to the wanted topics than to all of these.
const ALTERNATIVES = { gaming: 'gaming', sports: 'sports', '': 'music', comedy: 'comedy', vlog: 'a vlog', animals: 'animals', food: 'food', movies: 'a movie', gossip: 'celebrities', beauty: 'beauty', business: 'business', learning: 'science' };

// Words about how good something is, not what it is about. On X these switch on
// the layer trained to tell knowledge from slop.
const QUALITY = /\b(slop|junk|clickbait|brainrot|knowledge|insight\w*|interesting|useful|great|good|smart|quality|informative|valuable|teach\w*|(?<!\b(?:machine|deep|reinforcement) )learn\w*|educational)\b/g;

const NEGATIVE = String.raw`(?:do not|don'?t|dont|never)(?: (?:want|show|like|need|care))?(?: me)?(?: to)?(?: (?:see|watch|about))?|not interested in|(?:stop|quit) (?:showing|giving|recommending)(?: me)?|(?:get rid|sick|tired) of|no more|less|fewer|no|not|without|hide|remove|block|avoid|skip|exclude|except(?: for)?|filter out`;
const POSITIVE = String.raw`only|just|show me|show|i want|i like|i love|want|keep|focus on|allow|leave|let|but`;
const CUE = new RegExp(String.raw`\b(?:(${NEGATIVE})|(${POSITIVE}))\b`, 'g');
const FILLER = /\b(i|me|my|to|see|watch|want|like|any|all|the|a|an|of|for|on|about|is|are|that|which|relevant|related|content|contents|videos?|clips?|posts?|tweets?|threads?|shares?|sharing|more|stuff|things?|channels?|youtube|please|really|other|kind|type|only|just|with|in|do|does|did|bring|brings|give|gives|something|nothing|if|there|fine|okay|ok|also|some|most|mostly|many|almost|every|usual|normal|regular|feed|timeline|home|etc|stfu\w*|matters?|extremely|actually|truly|very|get|rid|up|out|from|them|through|alone|it|this|these|those|you|can|be|should|would|have|low|high|agency)\b/g;

export function parseRule(text) {
  const clean = text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
  const show = new Set(), hide = new Set();
  let polarity = show, from = 0;
  const take = (chunk, target) => {
    // "Everything else is fine" describes the default, not a topic.
    for (const clause of chunk.split(/[.;!?\n]/)) {
      if (/\b(everything|anything|rest)\b/.test(clause)) continue;
      for (const part of clause.split(/,|\/|&|\band\b|\bor\b|\bplus\b/)) {
        const topic = part.replace(FILLER, ' ').replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/\s+/g, ' ').trim();
        if (topic.length > 1) target.add(topic);
      }
    }
  };
  for (const cue of clean.matchAll(CUE)) {
    take(clean.slice(from, cue.index), polarity);
    polarity = cue[1] ? hide : show;
    from = cue.index + cue[0].length;
  }
  take(clean.slice(from), polarity);
  return { show: [...show], hide: [...hide] };
}

// Kinds of post people ask to lose. None of them is a topic, so each has its own
// trained layer. Spelling is loose because people type rules in a hurry.
const AVOID = {
  bait: /bait|farm\w*|\bslop\b|\b(junk|spam|giveaways?|grift\w*|guru\w*|hype)\b/,
  dopamine: /dopamin|\bslop\b|\b(junk|brain ?rot|memes?|bs|bullshit|trash|garbage|crap|shit|nonsense|low[- ]effort|time ?wast\w*)\b/,
  negative: /\b(negativ\w*|hate\w*|hating|(?:out)?rage\w*|toxic\w*|angry|anger|insults?|doom\w*|complain\w*|whining)\b/,
};

// Returns { quality, avoid, show, hide } for a rule about posts.
export function splitQuality({ show, hide }) {
  // Nobody asks to see these, so a wording that was read the wrong way round is put right.
  const misread = show.filter((t) => /bait|slop|negativ|toxic|\brage/.test(t));
  show = show.filter((t) => !misread.includes(t));
  hide = [...hide, ...misread];
  const avoid = Object.keys(AVOID).filter((kind) => hide.some((t) => AVOID[kind].test(t)));
  hide = hide.filter((t) => !Object.values(AVOID).some((words) => words.test(t)));
  // "Business insights" is both: a topic, and a wish for quality.
  const rest = (topics) => topics.map((t) => t.replace(QUALITY, ' ').replace(/\s+/g, ' ').trim()).filter((t) => t.length > 1);
  // Only what you ask to see sets a high bar: "no slop" alone must not hide a
  // normal post for teaching nothing.
  return { quality: show.some((t) => t.search(QUALITY) >= 0), avoid, show: rest(show), hide: rest(hide) };
}

export function expandRule(parsed) {
  const groups = new Set();
  const expand = (topics) => [...new Set(topics.flatMap((topic) => {
    const hits = Object.entries(GROUPS).filter(([, g]) => g.match.test(topic));
    hits.forEach(([name]) => groups.add(name));
    return hits.length ? hits.flatMap(([, g]) => g.topics) : [topic];
  }))];
  const show = expand(parsed.show), hide = expand(parsed.hide);
  const others = Object.entries(ALTERNATIVES).filter(([g, t]) => !groups.has(g) && !show.includes(t) && !hide.includes(t)).map(([, t]) => t);
  return { show, hide, others };
}

// True for "keep most, but no ...": whatever cannot be judged stays.
export function keepsMost(text) {
  const { quality, show } = splitQuality(parseRule(text));
  return !quality && !show.length;
}

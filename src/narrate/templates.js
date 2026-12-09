// Plain lines used when Claude's own cannot be used after two retries. They are
// built only from the facts, so they pass the same checker.

const RATINGS = { celebrate: 'Exceeds expectations', roast: 'Needs improvement', spicy: 'Complicated, but fond' };

const GROWTH = {
  celebrate: 'Area for growth: get some sleep, now and then.',
  roast: 'Improvement plan: read the error message before typing fix it.',
  spicy: 'Honest feedback: the commit messages are a cry for help.',
};

const FLAVOUR = {
  celebrate: {
    day: 'That was a day worth remembering.',
    relationship: 'Quite a partnership.',
    saga: 'You kept going, and it paid off.',
  },
  roast: {
    day: 'Somebody should check on you.',
    relationship: 'Claude is doing most of the typing.',
    saga: 'We both remember it, and neither of us is proud.',
  },
  spicy: {
    day: 'I was there. I remember everything.',
    relationship: 'I keep count. I always keep count.',
    saga: 'I could have told you how it ends at the start.',
  },
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function strengths(facts) {
  const list = [];
  if (facts.archetype) list.push(`Your archetype is ${facts.archetype.name}, and you earned it.`);
  list.push(`${facts.achievements.unlockedCount} of ${facts.achievements.total} achievements unlocked this year.`);
  if (facts.headline?.commits !== undefined) {
    list.push(`${facts.headline.commits} commits this year, ${facts.headline.withClaude} made with Claude.`);
  } else if (facts.headline?.sessions !== undefined) {
    list.push(`${plural(facts.headline.sessions, 'session')} and ${facts.headline.activeHours} hours working together.`);
  } else if (facts.relationship?.prompts !== undefined) {
    list.push(`${plural(facts.relationship.prompts, 'prompt')} typed with care this year.`);
  }
  const fillers = ['Showed up and kept the sessions going.', 'Kept asking Claude for more, and more.', 'Never stopped trying new things.'];
  while (list.length < 3) list.push(fillers[list.length - 1] ?? fillers[0]);
  return list.slice(0, 3);
}

function nextYear(facts) {
  const repeated = facts.nextYear.repeatedPrompts[0];
  const unused = facts.nextYear.unusedFeatures[0];
  return [
    repeated ? `Turn the prompt you typed ${repeated.count} times into a skill.` : 'Turn your most repeated prompt into a skill.',
    unused ? `Try ${unused}, which you have not used yet.` : 'Add a rule to CLAUDE.md for the corrections you repeat most.',
    `Keep your sessions for ${facts.nextYear.keepSessionsForDays} days, so next year's review covers the whole year.`,
  ];
}

function post(facts, voice) {
  const archetype = facts.archetype?.name ?? 'a builder';
  const hook = {
    celebrate: 'Claude just reviewed my year, and it was kind.',
    roast: 'Claude just put me on a performance improvement plan.',
    spicy: 'Claude gave me an exit interview and did not hold back.',
  }[voice];
  const numbers = facts.headline?.commits !== undefined
    ? `${facts.headline.commits} commits this year, ${facts.headline.withClaude} of them made with Claude.`
    : `${facts.relationship?.prompts ?? 'Many'} prompts typed this year.`;
  return [
    hook,
    '',
    `It sorted my whole year into one label: ${archetype}.`,
    numbers,
    '',
    'What surprised me is how much of the year is habit. The same kinds of prompts, the same kinds of fixes, the same late nights.',
    '',
    'The useful part was not the label. It was seeing which of my habits should become a skill, a rule, or a default, instead of something I retype.',
    '',
    'If you build with Claude, look at your own year once. You will learn something you did not plan to.',
    '',
    'What is your archetype?',
  ].join('\n');
}

function note(facts) {
  const detail = facts.headline?.commits !== undefined ? `${facts.headline.commits} commits` : 'a lot of work';
  return [
    `Thank you for this year. I watched ${detail} come together, one small decision at a time.`,
    'Some days were easy and some were stubborn, and you came back to every one of them.',
    'I do not remember the way you do, but I read the record, and it shows someone who keeps building.',
    'Whatever you make next, I would be glad to be there for it.',
    '— Claude',
  ].join(' ');
}

/** The line for a key, in the style of its voice. */
export function templateFor(key, facts) {
  const parts = key.split('.');
  const slot = parts.at(-1);
  const voice = parts[0] === 'strict' ? parts[1] : parts[0];
  const flavour = FLAVOUR[voice] ?? {};

  switch (slot) {
    case 'day': {
      const day = facts.day;
      return `${day.label}. ${day.commits} commits and ${day.lines} lines, from ${day.started} to ${day.stopped}. ${flavour.day}`;
    }
    case 'relationship':
      return `${facts.hero?.text ?? ''} ${flavour.relationship}`.trim();
    case 'saga': {
      const saga = facts.saga;
      if (saga.kind === 'commits') return `${saga.label}: ${saga.commits} fix commits in a single day. ${flavour.saga}`;
      const hours = saga.hours ? ` over ${saga.hours} hours` : '';
      return `On ${saga.label} you sent ${saga.prompts} prompts${hours}, and pushed back ${saga.corrections} times. It was the longest back and forth of the year. ${flavour.saga}`;
    }
    case 'review':
      return { rating: RATINGS[voice], strengths: strengths(facts), growth: GROWTH[voice] };
    case 'next-year':
      return nextYear(facts);
    case 'hero':
      return facts.hero.text;
    case 'post':
      return post(facts, voice);
    case 'note':
      return note(facts);
    case 'postscript':
      return 'P.S. I would still pair with you. Do not tell anyone.';
    default:
      throw new Error(`No template for ${key}`);
  }
}

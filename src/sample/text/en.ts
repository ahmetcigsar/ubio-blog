import type { SampleText } from '../../lib/server/sample-content';

export default {
  categories: {
    travel: { title: 'Travel', intro: 'Light, water and long walks.' },
    kitchen: { title: 'Kitchen', intro: 'Small recipes and better habits.' },
    design: { title: 'Design', intro: 'Things worth a second look.' },
    guide: { title: 'Guide', intro: 'How this site works, in two short posts.' },
  },
  posts: {
    welcome: {
      title: 'Welcome to your new site',
      excerpt: 'This is a sample post. Look around, change whatever you like and delete the samples when you are ready to publish your own.',
      tags: ['getting started'],
      alt: 'Snowy mountain ridges in the first light, with fog in the valleys',
      body: `
The posts, categories and pictures you see are samples. They are here so that you can judge the design with something in it.

## Three things to try

1. Open this post in the panel and change its title. The page changes as soon as you save.
2. Choose another theme under **Appearance**. The posts stay the same, the site looks new.
3. Write a draft of your own. Visitors do not see it until you publish it.

> [!TIP]
> You can change everything later: the name of the site, its colours, its menu and even the address of the panel.

## Removing the samples

On the **Overview** page of the panel, choose **Delete sample content**. The sample posts, their categories and their pictures go at once. A post you have edited is yours and stays.
`,
    },
    editor: {
      title: 'What you can write here',
      excerpt: 'Boxes, tables, lists to tick off, code and footnotes: the most useful blocks of the editor in one post.',
      tags: ['getting started', 'markdown'],
      alt: 'Painted wooden building blocks stacked on a table',
      body: `
The editor shows the text the way it will look on the site. Underneath it is plain Markdown, so you can take your words with you.

## A list to tick off

- [x] Give the site a name
- [x] Choose a theme
- [ ] Write the first post

## A table

| Block | Good for |
| --- | --- |
| Box | A tip or a warning |
| Table | Things to compare |
| Footnote | A detail that would interrupt |

> [!NOTE]
> Type \`/\` on an empty line to see the list of blocks.

## Code

\`\`\`js
const minutes = Math.ceil(words / 200);
\`\`\`

> [!DETAILS] A section that opens and closes
> A longer explanation can wait here until somebody wants to read it.

Footnotes keep the main text short.[^1]

[^1]: Like this one.
`,
    },
    dunes: {
      title: 'Walking in the dunes: light, sand and shoes',
      excerpt: 'Go early, follow the ridges and carry more water than you think you need.',
      tags: ['light', 'walking'],
      alt: 'Sand dunes with sharp ridges in low sunlight',
      body: `
Dunes look best when the sun is low. In the first and the last hour of the day every ripple casts a shadow, and the sand is cool enough to walk on.

## Follow the ridge

The side that faces the wind is firm, the sheltered side is soft. Along the crest you sink less and see more.

## What to carry

- More water than you expect to drink
- A light scarf against the wind
- Shoes that close at the ankle
- A charged phone and a map that works offline

> [!WARNING]
> The wind covers footprints quickly. Choose a landmark before you set off, and tell someone when you will be back.
`,
    },
    sea: {
      title: 'The hour before dark, by the sea',
      excerpt: 'Why the light changes so fast at sunset, and how to catch it with any camera.',
      tags: ['light', 'photography'],
      alt: 'The sun just above the horizon over a dark, rippled sea',
      body: `
When the sun is near the horizon, its light crosses far more air than at noon. Most of the blue is scattered on the way; red and gold are left.

## A simple plan

1. Arrive forty minutes early and find something for the foreground: a rock, a pier, a wave.
2. Hold the camera level. A sloping horizon is the first thing people notice.
3. Set the exposure for the sky. Dark water is easy to brighten later, a burnt-out sky is lost.
4. Stay after sunset. The softest colours often come ten to twenty minutes later.

And turn around once: the light on what is behind you may be the better picture.
`,
    },
    citrus: {
      title: 'A citrus salad in ten minutes',
      excerpt: 'Two oranges, one lemon and a little patience with the knife.',
      tags: ['recipes', 'quick'],
      alt: 'A bowl of oranges and lemons on a blue table, with two halves in front of it',
      body: `
## For two people

- 2 oranges
- 1 lemon
- 1 teaspoon of honey
- 1 tablespoon of olive oil
- A few mint leaves and a pinch of salt

## How to make it

1. Cut off the top and bottom of the oranges, stand them up and slice the peel away from top to bottom.
2. Cut the fruit into rounds as thick as a pencil. Keep the juice.
3. Stir the juice with the honey, the oil, the salt and the juice of half the lemon.
4. Pour it over the fruit, add the mint and wait five minutes.

> [!TIP]
> Salt brings out the sweetness of the oranges. A pinch is enough.
`,
    },
    coffee: {
      title: 'Better coffee with three small changes',
      excerpt: 'No new machine needed: a scale, fresh beans and a little patience do most of the work.',
      tags: ['coffee', 'habits'],
      alt: 'A speckled mug of coffee on a wooden table, next to two books and a spoon',
      body: `
Most disappointing cups have a simple cause. Change one thing at a time and taste the difference.

## 1. Weigh it

Start with 15 grams of coffee for 250 grams of water. Too weak? Add a gram next time.

## 2. Grind just before you brew

Ground coffee loses its aroma quickly. Without a grinder, buy small bags and close them well.

## 3. Let the water rest

Take the kettle off the heat and wait half a minute before you pour.

| It tastes | Try |
| --- | --- |
| Sour | A finer grind |
| Bitter | A coarser grind |
| Flat | Fresher beans |
`,
    },
    stairs: {
      title: 'What a staircase can teach you about design',
      excerpt: 'Nobody notices a good staircase. The same is true of a good page.',
      tags: ['architecture', 'design'],
      alt: 'A terracotta staircase with a blue vase at the top and an arch behind it',
      body: `
Nobody thinks about a staircase that works. The foot finds every step without looking, because each one is as high as the one before.

## Rhythm

A single step that is a little higher is enough to make people trip. A page or a form is no different: set a rhythm and keep it.

## A place to rest

Long flights of stairs have landings. Long texts need them too: a heading, a picture, an empty line.

## A reason to climb

Through the arch in the picture you see only a dark blue shape, and you want to know what is behind it. Give people something to look forward to.
`,
    },
    window: {
      title: 'One wall, one window, one afternoon',
      excerpt: 'A small exercise in seeing: watch the light move across a wall and write down what changes.',
      tags: ['light', 'design'],
      alt: 'Window light on an orange wall behind a vase with a green branch',
      body: `
Choose a wall that gets the sun in the afternoon. Put one object in front of it and look at it every half hour.

## What to write down

- Where the edge of the light is
- Which colour the shadow has (it is rarely grey)
- What you notice now that you did not see before

## Why it helps

A colour changes with the light that falls on it. After one afternoon you no longer choose a colour by its name, but by how it looks in the place where it will be.
`,
    },
  },
} satisfies SampleText;

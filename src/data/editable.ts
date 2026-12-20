// Every editable data file, described for the admin panel (/admin). The panel builds its forms from
// these descriptors, so each key here must match the JSON file exactly, and every key in the JSON must be
// described here (the panel only shows what's described). Types: src/lib/fields.ts.
import type { EditableFile, Field } from '../lib/fields';
import { DAYS } from '../lib/hours';

// ---- shared field builders ---------------------------------------------------------------------------

const text = (key: string, label: string, help?: string, required = true): Field => ({ key, label, type: 'text', help, required });
const textarea = (key: string, label: string, help?: string, required = true): Field => ({ key, label, type: 'textarea', help, required });
const rich = (key: string, label: string, help?: string, required = true): Field => ({ key, label, type: 'richtext', help, required });
const image = (key: string, label: string, help?: string, required = true): Field => ({ key, label, type: 'image', help, required });

const ONE_PARAGRAPH = 'One paragraph. You can use bold, italics and links.';
const PARAGRAPHS = 'One or more paragraphs. You can use bold, italics and links.';
const SECTION_LABEL = 'The small line above the heading.';

const faqList = (key: string, help?: string): Field => ({
  key,
  label: 'Questions and answers',
  type: 'list',
  itemLabel: 'Question',
  summary: 'question',
  help,
  fields: [text('question', 'Question'), rich('answer', 'Answer', ONE_PARAGRAPH)],
});

// ---- the files ---------------------------------------------------------------------------------------

export const EDITABLE: EditableFile[] = [
  {
    id: 'gallery',
    title: 'Gallery info',
    path: 'src/data/gallery.json',
    url: '/#visit',
    sections: [
      {
        title: 'Name and contact',
        help: 'Shown in the header, the footer, the Visit section, the contact form and search results.',
        fields: [
          text('name', 'Gallery name'),
          { key: 'email', label: 'Email address', type: 'email', required: true },
          { key: 'phone', label: 'Phone number', type: 'tel', required: true, help: 'Written as visitors should see it, e.g. (347) 743-4755.' },
        ],
      },
      {
        title: 'Address',
        fields: [
          {
            key: 'address',
            label: 'Street address',
            type: 'group',
            fields: [
              text('street', 'Street and number'),
              text('city', 'City'),
              text('region', 'State', 'Two letters, e.g. NY.'),
              text('postalCode', 'ZIP code'),
              text('country', 'Country code', 'Two letters, e.g. US.'),
            ],
          },
          text('area', 'Neighborhood', 'Shown under the address, e.g. "Historic District, between Broadway and First Street". The part before the first comma is used where space is short.', false),
        ],
      },
      {
        title: 'Opening hours',
        help: 'Change the hours here and every page follows: the top bar, the footer, the Visit section, the FAQs and search results.',
        fields: [
          { key: 'hours', label: 'Opening hours', type: 'hours', required: true },
          text('admission', 'Admission', 'e.g. "Free" or "$5, free for children".'),
        ],
      },
      {
        title: 'Social media',
        fields: [
          {
            key: 'social',
            label: 'Social media links',
            type: 'list',
            itemLabel: 'Link',
            summary: 'label',
            help: 'Listed in the footer and the Visit section.',
            fields: [
              text('label', 'Name', 'e.g. Instagram.'),
              { key: 'url', label: 'Link', type: 'url', required: true },
              text('handle', 'Account name', 'e.g. @hollandtunnelnewburgh. Shown in the Visit section.', false),
            ],
          },
        ],
      },
      {
        title: 'Footer',
        fields: [textarea('footerNote', 'Short note in the footer', 'Each line shows on its own line.', false)],
      },
    ],
  },

  {
    id: 'home',
    title: 'Home page',
    path: 'src/data/pages/home.json',
    url: '/',
    sections: [
      {
        title: 'Browser tab and search results',
        fields: [{ key: 'meta', label: 'Page title', type: 'group', fields: [text('title', 'Page title', 'Shown in the browser tab and as the headline in Google.')] }],
      },
      {
        title: 'Top of the page',
        help: 'The featured show, its dates and artists come from the show itself.',
        fields: [
          {
            key: 'hero',
            label: 'Top of the page',
            type: 'group',
            fields: [
              text('intro', 'Line after the gallery name', 'e.g. "Contemporary art, music & film in Newburgh, NY".'),
              textarea('betweenNote', 'Note when no show is coming up', 'Shown only when there is no current or upcoming show.'),
            ],
          },
        ],
      },
      {
        title: 'Art, music & film',
        help: 'Upcoming concerts are added at the top automatically from the shows. The items below follow them.',
        fields: [
          {
            key: 'program',
            label: 'Program',
            type: 'group',
            fields: [
              text('kicker', 'Small line above the heading'),
              text('heading', 'Heading'),
              text('concertUpcomingNote', 'Note under an upcoming concert', 'e.g. "Suggested donation $10."'),
              text('concertPastNote', 'Note under a concert that just happened'),
              {
                key: 'items',
                label: 'Program items',
                type: 'list',
                itemLabel: 'Item',
                summary: 'title',
                fields: [
                  text('when', 'When', 'e.g. "Monthly" or "This fall".'),
                  text('tag', 'Small label', 'e.g. "Cinema Club · Doors 6 pm, film 7 pm".'),
                  text('title', 'Title'),
                  { key: 'link', label: 'Link', type: 'url', help: 'Where the title leads, e.g. /schools or #newsletter. Leave empty for no link.' },
                  textarea('text', 'Description'),
                  image('image', 'Picture', 'Small picture beside the item. The description may stay empty when the picture is only decoration.', false),
                  text('anchor', 'Link name (optional)', 'Lets other pages link straight to this item, e.g. "cinema-club" makes /#cinema-club work. Leave as is if unsure.', false),
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'Recent shows',
        help: 'The shows themselves are picked automatically.',
        fields: [{ key: 'recent', label: 'Recent shows', type: 'group', fields: [text('heading', 'Heading')] }],
      },
      {
        title: 'Artists',
        help: 'The number and the names are counted from the artist profiles.',
        fields: [{ key: 'artists', label: 'Artists', type: 'group', fields: [text('heading', 'Heading'), textarea('text', 'Short intro')] }],
      },
      {
        title: 'The story',
        fields: [
          {
            key: 'story',
            label: 'The story',
            type: 'group',
            fields: [
              text('label', 'Small line above the heading'),
              text('heading', 'Heading'),
              rich('body', 'Story', PARAGRAPHS),
              image('founderImage', 'Founder photo'),
              rich('founderCaption', 'Text beside the founder photo', ONE_PARAGRAPH),
              {
                key: 'quote',
                label: 'Press quote',
                type: 'group',
                fields: [textarea('text', 'Quote', 'Without quotation marks; they are added for you.'), text('cite', 'Who said it')],
              },
              {
                key: 'timeline',
                label: 'Timeline',
                type: 'list',
                itemLabel: 'Year',
                summary: 'year',
                fields: [text('year', 'Year'), text('text', 'What happened')],
              },
            ],
          },
        ],
      },
      {
        title: 'Rent the studio',
        fields: [
          {
            key: 'rent',
            label: 'Rent the studio',
            type: 'group',
            fields: [
              text('kicker', 'Small line above the heading'),
              text('heading', 'Heading'),
              textarea('text', 'Short intro'),
              { key: 'images', label: 'Photos', type: 'images', help: 'Two photos side by side work best.' },
            ],
          },
        ],
      },
      {
        title: 'Plan your visit',
        help: 'Address, hours, admission and contact details come from "Gallery info".',
        fields: [
          {
            key: 'visit',
            label: 'Plan your visit',
            type: 'group',
            fields: [
              text('heading', 'Heading'),
              rich('aside', 'Note under the details', ONE_PARAGRAPH, false),
              {
                key: 'gettingHere',
                label: 'Getting here',
                type: 'group',
                fields: [
                  text('heading', 'Heading'),
                  {
                    key: 'items',
                    label: 'Ways to get here',
                    type: 'list',
                    itemLabel: 'Row',
                    summary: 'title',
                    help: 'Each row opens when a visitor clicks it. Add one for parking, for example.',
                    fields: [text('title', 'Title'), rich('text', 'Directions', PARAGRAPHS)],
                  },
                ],
              },
              {
                key: 'mapPhotos',
                label: 'Photos on the map',
                type: 'list',
                itemLabel: 'Photo',
                summary: 'tab',
                help: 'The first photo shows in the bubble on the map; visitors can switch between all of them.',
                fields: [
                  image('image', 'Photo'),
                  text('tab', 'Button label', 'Short, e.g. "At the door".'),
                  text('caption', 'Caption'),
                  text('focus', 'Crop focus (optional)', 'Which part of the photo stays in view in the small bubble, e.g. "50% 86%" (across, down). Leave empty for the center.', false),
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'Good to know (questions)',
        help: 'The answer to the first question, "Is it open?", is written for you from the opening hours and the current show.',
        fields: [
          {
            key: 'faq',
            label: 'Good to know',
            type: 'group',
            fields: [text('heading', 'Heading'), text('openQuestion', 'First question (answered for you)'), faqList('items')],
          },
        ],
      },
      {
        title: 'Newsletter',
        fields: [{ key: 'newsletter', label: 'Newsletter', type: 'group', fields: [text('heading', 'Heading'), textarea('text', 'Short intro')] }],
      },
    ],
  },

  {
    id: 'about',
    title: 'About page',
    path: 'src/data/pages/about.json',
    url: '/about',
    sections: [
      {
        title: 'Browser tab and search results',
        fields: [
          {
            key: 'meta',
            label: 'Search results',
            type: 'group',
            fields: [
              text('title', 'Page title', 'Shown in the browser tab and as the headline in Google.'),
              textarea('description', 'Search result summary', 'One or two sentences, about 155 characters, shown under the title in Google.'),
            ],
          },
        ],
      },
      {
        title: 'Top of the page',
        fields: [
          {
            key: 'hero',
            label: 'Top of the page',
            type: 'group',
            fields: [
              text('heading', 'Heading'),
              text('since', 'Line under the heading'),
              textarea('lede', 'Short intro', 'If it mentions the opening hours, update it when the hours change.'),
              { key: 'quote', label: 'Quote', type: 'group', fields: [textarea('text', 'Quote', 'Without quotation marks; they are added for you.'), text('cite', 'Who said it')] },
            ],
          },
        ],
      },
      {
        title: 'The story',
        fields: [
          {
            key: 'story',
            label: 'The story',
            type: 'group',
            fields: [
              text('label', 'Small line above the heading'),
              text('heading', 'Heading'),
              {
                key: 'timeline',
                label: 'Timeline',
                type: 'list',
                itemLabel: 'Year',
                summary: 'year',
                fields: [
                  text('year', 'Year', 'e.g. 1997, or "Now".'),
                  text('title', 'Bold start', 'e.g. "The garden shed."', false),
                  rich('text', 'What happened', ONE_PARAGRAPH),
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'The founder',
        fields: [
          {
            key: 'founder',
            label: 'The founder',
            type: 'group',
            fields: [text('label', 'Small line above the heading'), text('heading', 'Heading'), image('image', 'Portrait'), rich('body', 'Biography', PARAGRAPHS)],
          },
        ],
      },
      {
        title: 'Paros',
        fields: [
          {
            key: 'paros',
            label: 'Paros',
            type: 'group',
            fields: [
              text('label', 'Small line above the heading'),
              text('heading', 'Heading'),
              rich('body', 'Text', PARAGRAPHS),
              {
                key: 'interview',
                label: 'Interview link',
                type: 'group',
                help: 'Leave the link empty to hide it.',
                fields: [text('label', 'Link text', undefined, false), { key: 'url', label: 'Link', type: 'url' }],
              },
              { key: 'images', label: 'Photos', type: 'images', help: 'Two photos side by side work best.' },
            ],
          },
        ],
      },
      {
        title: 'Press',
        fields: [
          {
            key: 'press',
            label: 'Press',
            type: 'group',
            fields: [
              text('label', 'Small line above the heading'),
              text('heading', 'Heading'),
              {
                key: 'quotes',
                label: 'Quotes',
                type: 'list',
                itemLabel: 'Quote',
                summary: 'cite',
                fields: [textarea('text', 'Quote', 'Without quotation marks; they are added for you.'), text('cite', 'Source', 'e.g. "The New York Times, 1998".', false)],
              },
            ],
          },
        ],
      },
      {
        title: 'Film and book',
        fields: [
          {
            key: 'film',
            label: 'Film and book',
            type: 'group',
            fields: [
              text('label', 'Small line above the heading'),
              text('heading', 'Heading'),
              textarea('text', 'Text'),
              textarea('note', 'Smaller note', undefined, false),
            ],
          },
        ],
      },
      {
        title: 'Today',
        fields: [
          {
            key: 'today',
            label: 'Today',
            type: 'group',
            fields: [
              text('label', 'Small line above the heading'),
              text('heading', 'Heading'),
              textarea('lede', 'Text'),
              { key: 'images', label: 'Photos', type: 'images', help: 'Two photos side by side work best.' },
            ],
          },
        ],
      },
      {
        title: 'Quick facts (questions)',
        help: 'The last two answers end with the opening hours and the current show, written for you.',
        fields: [
          {
            key: 'faq',
            label: 'Quick facts',
            type: 'group',
            fields: [
              text('heading', 'Heading'),
              faqList('items', 'Shown first, before the two questions below.'),
              text('whereQuestion', '"Where" question'),
              textarea('whereAnswer', '"Where" answer', 'The opening hours are added after it.'),
              text('openQuestion', '"Still open" question'),
              textarea('openNote', 'Extra sentence in the "still open" answer', 'Goes after the hours and address, before the current show.', false),
            ],
          },
        ],
      },
      {
        title: 'Newsletter',
        fields: [{ key: 'newsletter', label: 'Newsletter', type: 'group', fields: [text('heading', 'Heading'), textarea('text', 'Short intro')] }],
      },
    ],
  },

  {
    id: 'rent',
    title: 'Rent page',
    path: 'src/data/pages/rent.json',
    url: '/rent',
    sections: [
      {
        title: 'Browser tab and search results',
        fields: [
          {
            key: 'meta',
            label: 'Search results',
            type: 'group',
            fields: [
              text('title', 'Page title', 'Shown in the browser tab and as the headline in Google.'),
              textarea('description', 'Search result summary', 'One or two sentences, about 155 characters, shown under the title in Google.'),
            ],
          },
        ],
      },
      {
        title: 'Top of the page',
        fields: [
          {
            key: 'hero',
            label: 'Top of the page',
            type: 'group',
            fields: [
              text('kicker', 'Small line above the heading'),
              text('heading', 'Heading'),
              text('headingAccent', 'Second part of the heading', 'Shown on its own line in orange.', false),
              textarea('lede', 'Short intro'),
              image('image', 'Background photo', 'Also used as the picture when the page is shared.'),
            ],
          },
        ],
      },
      {
        title: 'Key facts',
        fields: [
          {
            key: 'specs',
            label: 'Key facts',
            type: 'list',
            itemLabel: 'Fact',
            summary: 'value',
            help: 'Four short tiles under the photo.',
            fields: [text('value', 'Big text', 'e.g. "900 sq ft".'), text('text', 'Small text')],
          },
        ],
      },
      {
        title: 'The space',
        help: 'The description and the list of what\'s included are under "Rental spaces".',
        fields: [{ key: 'space', label: 'The space', type: 'group', fields: [text('label', 'Small line above the heading'), text('heading', 'Heading')] }],
      },
      {
        title: 'Ways to rent',
        fields: [
          {
            key: 'terms',
            label: 'Ways to rent',
            type: 'group',
            fields: [
              text('label', 'Small line above the heading'),
              text('heading', 'Heading'),
              { key: 'items', label: 'Options', type: 'list', itemLabel: 'Option', summary: 'title', fields: [text('title', 'Title'), textarea('text', 'Text')] },
            ],
          },
        ],
      },
      {
        title: 'Made for',
        fields: [
          {
            key: 'uses',
            label: 'Made for',
            type: 'group',
            fields: [
              text('label', 'Small line above the heading'),
              text('heading', 'Heading'),
              { key: 'items', label: 'Uses', type: 'list', itemLabel: 'Use', summary: 'title', fields: [text('title', 'Title'), textarea('text', 'Text')] },
            ],
          },
        ],
      },
      {
        title: 'Photos',
        help: 'The photos themselves are under "Rental spaces".',
        fields: [{ key: 'photos', label: 'Photos', type: 'group', fields: [text('label', 'Small line above the heading'), text('heading', 'Heading')] }],
      },
      {
        title: 'Inquiry form',
        fields: [
          {
            key: 'inquire',
            label: 'Inquiry form',
            type: 'group',
            fields: [text('label', 'Small line above the heading'), text('heading', 'Heading'), textarea('lede', 'Text above the form')],
          },
        ],
      },
    ],
  },

  {
    id: 'rentals',
    title: 'Rental spaces',
    path: 'src/data/rentals.json',
    url: '/rent',
    sections: [
      {
        title: 'Spaces',
        help: 'The Rent page shows the first space.',
        fields: [
          {
            key: 'spaces',
            label: 'Spaces',
            type: 'list',
            itemLabel: 'Space',
            summary: 'name',
            fields: [
              text('name', 'Name', 'e.g. "The Studio".'),
              textarea('description', 'Description'),
              text('rates', 'Rates', 'e.g. "$40 an hour, $900 a month". Leave empty to say rates are given on request.', false),
              { key: 'included', label: "What's included", type: 'strings', itemLabel: 'Feature', help: 'One feature per line, e.g. "Shared bathroom". Also given to search engines.' },
              {
                key: 'photos',
                label: 'Photos',
                type: 'images',
                help: 'Shown in a grid with a photo viewer. Size: "wide", "tall" or "wide tall" sets how much room each photo takes in the grid.',
              },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'contact',
    title: 'Contact form texts',
    path: 'src/data/pages/contact.json',
    url: '/#visit',
    sections: [
      {
        title: 'Form headings',
        help: 'Clicking the email address opens a short form. Its heading and intro depend on the page the visitor is on.',
        fields: [
          {
            key: 'topics',
            label: 'Topics',
            type: 'group',
            fields: (
              [
                ['general', 'General (most pages)'],
                ['visit', 'Plan a visit (Visit section)'],
                ['rent', 'Rent page'],
                ['exhibitions', 'Exhibitions pages'],
                ['events', 'Events pages'],
                ['artists', 'Artist profiles'],
                ['schools', 'School visits page'],
                ['archive', '"Add me to the archive"'],
              ] as const
            ).map(([key, label]): Field => ({
              key,
              label,
              type: 'group',
              fields: [
                text('title', 'Heading', 'Also the subject of the email you receive.'),
                textarea('intro', 'Intro', key === 'visit' ? 'Shown after the opening hours, which are added for you.' : undefined, key !== 'visit'),
              ],
            })),
          },
        ],
      },
      {
        title: 'After sending',
        fields: [{ key: 'thanks', label: 'Thank-you message', type: 'group', fields: [text('title', 'Heading'), textarea('message', 'Message')] }],
      },
    ],
  },
];

// ---- validation ------------------------------------------------------------------------------------

/** Pictures that may go without a description because they are only decoration (by field path). */
const ALT_OPTIONAL = new Set(['home:program.items.image']);

const RICH_TAGS = new Set(['p', 'h2', 'h3', 'strong', 'em', 'a', 'ul', 'ol', 'li', 'br']);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isEmpty = (v: unknown) =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const dayName = (d: string) => d[0].toUpperCase() + d.slice(1);
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function checkImage(v: unknown, where: string, altOptional: boolean, out: string[]) {
  if (v === null || v === undefined) return;
  if (!isObj(v)) return void out.push(`${where}: this picture isn't set up correctly.`);
  const src = typeof v.src === 'string' ? v.src.trim() : '';
  if (!src) return void out.push(`${where}: choose a picture.`);
  if (!src.startsWith('/') && !/\.(jpe?g|png|webp|avif|gif)$/i.test(src)) out.push(`${where}: "${src}" isn't a picture file.`);
  if (!altOptional && (typeof v.alt !== 'string' || !v.alt.trim())) out.push(`${where}: describe the picture for people who can't see it.`);
}

function checkRich(v: string, where: string, out: string[]) {
  for (const m of v.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g)) {
    const tag = m[1].toLowerCase();
    if (!RICH_TAGS.has(tag)) {
      out.push(`${where}: uses formatting that isn't allowed (<${tag}>).`);
      continue;
    }
    if (tag === 'a' && !m[0].startsWith('</') && !/\bhref\s*=\s*"[^"]+"/.test(m[2])) out.push(`${where}: a link has no address.`);
  }
  if (/javascript:/i.test(v)) out.push(`${where}: contains a link that isn't allowed.`);
}

function checkHours(v: unknown, where: string, out: string[]) {
  if (!isObj(v) || !isObj(v.days)) return void out.push(`${where}: the opening hours aren't set up correctly.`);
  for (const [d, span] of Object.entries(v.days)) {
    if (!(DAYS as readonly string[]).includes(d)) {
      out.push(`${where}: "${d}" isn't a day of the week.`);
      continue;
    }
    if (span === null) continue;
    if (!isObj(span) || typeof span.opens !== 'string' || typeof span.closes !== 'string') {
      out.push(`${where}: ${dayName(d)} needs an opening and a closing time.`);
      continue;
    }
    if (!TIME.test(span.opens)) out.push(`${where}: ${dayName(d)} opening time "${span.opens}" isn't a time (use e.g. 13:00).`);
    if (!TIME.test(span.closes)) out.push(`${where}: ${dayName(d)} closing time "${span.closes}" isn't a time (use e.g. 17:00).`);
    if (TIME.test(span.opens) && TIME.test(span.closes) && minutes(span.closes) <= minutes(span.opens))
      out.push(`${where}: on ${dayName(d)} the closing time must be after the opening time.`);
  }
  if (typeof v.byAppointment !== 'boolean') out.push(`${where}: say whether the gallery also opens by appointment.`);
}

function checkFields(fileId: string, fields: Field[], data: Record<string, unknown>, trail: string[], path: string[], out: string[]) {
  for (const f of fields) {
    const v = data[f.key];
    const where = [...trail, f.label].join(' › ');
    const fieldPath = [...path, f.key];
    if (f.required && isEmpty(v) && f.type !== 'checkbox') {
      out.push(`${where}: this can't be empty.`);
      continue;
    }
    if (isEmpty(v)) continue;
    switch (f.type) {
      case 'text': case 'textarea': case 'url': case 'tel': case 'date': case 'time': case 'select':
        if (typeof v !== 'string') { out.push(`${where}: should be text.`); break; }
        if (f.type === 'time' && !TIME.test(v)) out.push(`${where}: "${v}" isn't a time (use e.g. 13:00).`);
        if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) out.push(`${where}: "${v}" isn't a date.`);
        if (f.type === 'url' && !/^(https?:\/\/\S+|\/\S*|#\S+|mailto:\S+)$/.test(v.trim()))
          out.push(`${where}: "${v}" isn't a link (start with https://, / or #).`);
        if (f.type === 'select' && !f.options.some((o) => o.value === v)) out.push(`${where}: "${v}" isn't one of the choices.`);
        break;
      case 'email':
        if (typeof v !== 'string' || !EMAIL_RE.test(v.trim())) out.push(`${where}: "${String(v)}" isn't an email address.`);
        break;
      case 'number':
        if (typeof v !== 'number' || !Number.isFinite(v)) out.push(`${where}: should be a number.`);
        break;
      case 'checkbox':
        if (typeof v !== 'boolean') out.push(`${where}: should be on or off.`);
        break;
      case 'richtext':
        if (typeof v !== 'string') out.push(`${where}: should be text.`);
        else checkRich(v, where, out);
        break;
      case 'image':
        checkImage(v, where, ALT_OPTIONAL.has(`${fileId}:${fieldPath.join('.')}`), out);
        break;
      case 'images':
        if (!Array.isArray(v)) { out.push(`${where}: should be a list of pictures.`); break; }
        v.forEach((img, i) => checkImage(img, `${where} › picture ${i + 1}`, ALT_OPTIONAL.has(`${fileId}:${fieldPath.join('.')}`), out));
        break;
      case 'pdf':
        if (typeof v !== 'string' || !/^\/.+\.pdf$/i.test(v)) out.push(`${where}: should be a PDF file.`);
        break;
      case 'strings':
        if (!Array.isArray(v) || v.some((s) => typeof s !== 'string')) out.push(`${where}: should be a list of lines.`);
        else if (v.some((s) => !s.trim())) out.push(`${where}: remove the empty ${f.itemLabel.toLowerCase()}.`);
        break;
      case 'hours':
        checkHours(v, where, out);
        break;
      case 'group':
        if (!isObj(v)) out.push(`${where}: isn't set up correctly.`);
        else checkFields(fileId, f.fields, v, [...trail, f.label], fieldPath, out);
        break;
      case 'list':
        if (!Array.isArray(v)) { out.push(`${where}: should be a list.`); break; }
        v.forEach((item, i) => {
          const name = f.summary && isObj(item) && typeof item[f.summary] === 'string' && item[f.summary] ? `"${item[f.summary]}"` : `${f.itemLabel.toLowerCase()} ${i + 1}`;
          if (!isObj(item)) out.push(`${where} › ${name}: isn't set up correctly.`);
          else checkFields(fileId, f.fields, item, [...trail, f.label, name], fieldPath, out);
        });
        break;
    }
  }
}

/** Plain-language problems with a file's data before publishing; an empty list means it's fine. */
export function validateEditable(id: string, data: unknown): string[] {
  const file = EDITABLE.find((f) => f.id === id);
  if (!file) return [`There is no editable file called "${id}".`];
  if (!isObj(data)) return [`${file.title}: the data isn't set up correctly.`];
  const out: string[] = [];
  checkFields(id, file.sections.flatMap((s) => s.fields), data, [], [], out);
  if (id === 'rentals' && Array.isArray(data.spaces) && data.spaces.length === 0) out.push('Spaces: add at least one space.');
  return [...new Set(out)];
}

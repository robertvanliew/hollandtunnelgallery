import { defineCollection, reference } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// One JSON file per entry so a git-based CMS (Decap, Tina) or Sanity can map 1:1 onto these.
// Empty strings / arrays mean "unknown": templates hide them, they are never guessed.

const isoDate = z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, 'ISO date: YYYY, YYYY-MM or YYYY-MM-DD');

const shows = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/shows' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      dates: z.string(), // as the gallery writes them, e.g. "Sep 12 – Oct 11, 2026"
      year: z.number().int(),
      venue: z.string(),
      type: z.string(), // "Exhibition", "Concert", "Performance", "Solo exhibition · curated by …"
      startDate: isoDate,
      endDate: isoDate.optional(),
      reception: z.string().optional(), // e.g. "Saturday, Sep 12, 3–6 pm"
      description: z.string().optional(), // short text shown on Home and Exhibitions while it's featured
      aboutTitle: z.string().optional(), // Exhibitions page "About the show" heading
      about: z.array(z.string()).optional(), // Exhibitions page "About the show" paragraphs
      image: image().optional(),
      imageAlt: z.string().optional(),
      // A photo for the show's card on the home page only, for a show without a main picture. (A main picture
      // also stands in on the profiles of its artists; one artist's work must not do that for the others.)
      cardImage: image().optional(),
      cardImageAlt: z.string().optional(),
      // The credit line under a picture: "Artist, *Title*, 2025, medium, size" (*…* sets the title in italics).
      // Without one, the description (alt text) is shown instead.
      imageCaption: z.string().optional(),
      // Every picture is an artwork, shown whole (never cropped to fit a frame).
      artworks: z.boolean().optional(),
      // More photos for the show's page; each needs alt text, and may have a caption (as imageCaption).
      gallery: z.array(z.object({ image: image(), alt: z.string(), caption: z.string().optional() })).optional(),
      // A short clip from the show (an .mp4 in /public), with a still to show before it plays.
      video: z.object({ src: z.string(), poster: image(), caption: z.string() }).optional(),
      // Everyone in the show by name. People with a profile are linked from their own profile's `shows`;
      // this list adds the ones without a profile, so the show page can name everybody.
      artists: z.array(z.string()).optional(),
      // Dated happenings within the show: opening, talks, performances, closing.
      program: z.array(z.object({ date: z.string(), text: z.string() })).optional(),
      // Curator's and artists' statements, each under its own heading.
      statements: z.array(z.object({ by: z.string(), title: z.string().optional(), paragraphs: z.array(z.string()), photo: image().optional(), photoAlt: z.string().optional(), photoCaption: z.string().optional() })).optional(),
      // Reviews and articles about the show.
      press: z.array(z.object({ title: z.string(), outlet: z.string(), url: z.string().url() })).optional(),
      // Added by the admin panel; all optional, so older files stay valid.
      pressRelease: z.string().regex(/^\/press\/[\w.-]+\.pdf$/).optional(), // a PDF in public/press
      startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(), // events: 24-hour start time
      endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      performers: z.array(z.string()).optional(), // events: names as on the poster
      donation: z.string().optional(), // events: suggested donation, e.g. "$10"
      ticketUrl: z.string().url().optional(), // events: ticket or RSVP link
    }),
});

const str = z.string().default('');
const list = <T extends z.ZodType>(t: T) => z.array(t).default([]);

const artists = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/artists' }),
  schema: ({ image }) =>
    z
      .object({
        name: z.string(),
        slug: z.string().regex(/^[a-z0-9-]+$/),
        also_known_as: list(z.string()),
        kind: z.enum(['visual artist', 'multidisciplinary', 'musician', 'performer']),
        roles: list(z.string()),
        based_in: str,
        origin: str,
        born: str,
        died: str,
        education: list(z.object({ school: str, degree: str, year: str })),
        bio_short: z.string().min(1),
        bio_long: str,
        practice: str,
        career_timeline: list(z.object({ year: str, event: str })),
        selected_exhibitions: list(z.object({ year: str, title: str, venue: str, city: str })),
        collections: list(z.string()),
        awards_residencies: list(z.object({ year: str, name: str })),
        teaching: list(z.string()),
        press: list(z.object({ year: str, title: str, outlet: str, url: str })),
        recordings_or_publications: list(z.object({ year: str, title: str, label_or_publisher: str })),
        collaborators_and_connections: list(z.object({ name: str, relation: str })),
        links: z
          .object({
            website: str,
            instagram: str,
            wikipedia: str,
            wikidata: str,
            bandcamp: str,
            spotify: str,
            youtube: str,
            other: list(z.string()),
          })
          .default({}),
        verification: z.object({
          status: z.enum(['verified', 'likely', 'unverified']),
          evidence: str,
          sources: list(z.string()),
        }),
        open_questions: list(z.string()),
        // Appearances: the artist <-> show links. Every connection on the site is computed from these.
        shows: list(reference('shows')),
        image: image().optional(),
        imageAlt: z.string().optional(),
        // Where to centre the profile photo when it is cropped to a square frame (CSS object-position,
        // e.g. "72% 45%"). Set it for photos of the artist; leave it out for artworks, which are shown whole.
        imageFocus: z.string().regex(/^\d{1,3}% \d{1,3}%$/).optional(),
        // Artist film (shown on the profile and screened on school visits). YouTube, Vimeo or an .mp4.
        video: z
          .object({
            url: z.string().url(),
            title: z.string(),
            description: z.string().optional(),
            uploadDate: isoDate, // YYYY-MM-DD, required by Google for video results
            duration: z.string().regex(/^PT(\d+H)?(\d+M)?(\d+S)?$/, 'ISO 8601 duration, e.g. PT9M30S').optional(),
            poster: image(), // still frame shown before playing; also the video thumbnail for search
            captions: z.string().optional(), // path to a .vtt file in /public (for .mp4 films)
          })
          .optional(),
      })
      .refine((a) => !a.image || !!a.imageAlt, { message: 'imageAlt is required when image is set' }),
});

export const collections = { artists, shows };

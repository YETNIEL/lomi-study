/**
 * Seed data for the three certificate templates.
 *
 * The citation text is copied VERBATIM from the CATS object of the original
 * single-file prototype (Freshman_Welcoming_Certificate_Maker__2.html).
 * The colours are the exact hex values from the prototype's stylesheet,
 * verified against the file on 2026-11-28:
 * - coordinator: cream paper #fdf8ec, navy #16233f, edge band #1a2c49
 * - supervisor: white paper, teal band gradient #0e4f4a -> #14655f -> #0d423e
 * - volunteer: warm paper #fdf6e9, bronze frame/laurel #a06a1c
 *
 * This file only exports the records. The seed runner that inserts them
 * (upsert by key, inside a transaction) is the api worker's job.
 */

import type { CategoryKey, CertificateDesign } from "@lomi-study/shared";

export interface TemplateSeed {
  key: CategoryKey;
  label: string;
  code: string;
  citation: string;
  designJson: CertificateDesign;
}

const FONTS: CertificateDesign["fonts"] = {
  display: "Cinzel",
  body: "Cormorant Garamond",
  alt: "Playfair Display",
  sans: "Public Sans",
};

export const templateSeeds: TemplateSeed[] = [
  {
    key: "coordinator",
    label: "Coordinator",
    code: "CO",
    citation:
      "In recognition of outstanding leadership as a Coordinator of the Freshman Welcoming Program — overseeing every liaison connection, directing the allocation of resources, and carrying the greatest responsibility so that our new students were received with care, order and excellence.",
    designJson: {
      design: "coordinator",
      colors: {
        background: "#fdf8ec",
        accent: "#16233f",
        frame: "#1a2c49",
      },
      fonts: FONTS,
    },
  },
  {
    key: "supervisor",
    label: "Supervisor",
    code: "SU",
    citation:
      "In recognition of dedicated service as a Supervisor of the Freshman Welcoming Program — serving as the bridge between the coordinators and the volunteers, taking charge of the place assigned to them, and answering for everything that happened around it.",
    designJson: {
      design: "supervisor",
      colors: {
        background: "#ffffff",
        accent: "#14655f",
        frame: "#0e4f4a",
        bandGradient: ["#0e4f4a", "#14655f", "#0d423e"],
      },
      fonts: FONTS,
    },
  },
  {
    key: "volunteer",
    label: "Volunteer",
    code: "VO",
    citation:
      "In recognition of selfless service as a Volunteer of the Freshman Welcoming Program — helping our new students purely from goodwill, from carrying their luggage on arrival to showing them to their dormitories, and making AASTU feel like home from the very first day.",
    designJson: {
      design: "volunteer",
      colors: {
        background: "#fdf6e9",
        accent: "#a06a1c",
        frame: "#a06a1c",
      },
      fonts: FONTS,
    },
  },
];

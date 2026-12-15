import type { PageData, PageMode, PanelData } from './types.ts';

export interface LayoutTemplate {
  id: string;
  name: string;
  mode: PageMode;
  description: string;
  panelCount: number;
  buildPanels: (existingPanels?: PanelData[]) => PanelData[];
}

function makePanel(
  index: number,
  x: number,
  y: number,
  width: number,
  height: number,
  label: string,
  prev?: PanelData,
): PanelData {
  return {
    id: prev?.id ?? `panel-${index + 1}`,
    label: prev?.label || label,
    x,
    y,
    width,
    height,
    assetId: prev?.assetId,
    caption: prev?.caption,
    imageTransform: prev?.imageTransform ?? { scale: 1, offsetX: 0, offsetY: 0 },
    borderWidth: prev?.borderWidth ?? 2,
    zIndex: index + 1,
  };
}

export const LAYOUT_TEMPLATES: LayoutTemplate[] = [
  {
    id: 'comic-establishing-3',
    name: 'Establishing 3-Panel',
    mode: 'comic',
    description: 'Wide cinematic opener above two balanced action frames.',
    panelCount: 3,
    buildPanels: (prev = []) => [
      makePanel(0, 3, 3, 94, 43, 'Panel 1 — Establishing', prev[0]),
      makePanel(1, 3, 49, 45.5, 48, 'Panel 2 — Action', prev[1]),
      makePanel(2, 51.5, 49, 45.5, 48, 'Panel 3 — Close-Up', prev[2]),
    ],
  },
  {
    id: 'comic-classic-2x2',
    name: 'Classic 2×2 Grid',
    mode: 'comic',
    description: 'Four equal story beats with disciplined comic gutters.',
    panelCount: 4,
    buildPanels: (prev = []) => [
      makePanel(0, 3, 3, 45.5, 45.5, 'Panel 1', prev[0]),
      makePanel(1, 51.5, 3, 45.5, 45.5, 'Panel 2', prev[1]),
      makePanel(2, 3, 51.5, 45.5, 45.5, 'Panel 3', prev[2]),
      makePanel(3, 51.5, 51.5, 45.5, 45.5, 'Panel 4', prev[3]),
    ],
  },
  {
    id: 'comic-action-3row',
    name: '3-Row Widescreen',
    mode: 'comic',
    description: 'Three stacked letterbox tiers for cinematic pacing.',
    panelCount: 3,
    buildPanels: (prev = []) => [
      makePanel(0, 3, 3, 94, 29, 'Tier 1 — Wide', prev[0]),
      makePanel(1, 3, 35.5, 94, 29, 'Tier 2 — Beat', prev[1]),
      makePanel(2, 3, 68, 94, 29, 'Tier 3 — Reveal', prev[2]),
    ],
  },
  {
    id: 'comic-manga-dynamic',
    name: 'Dynamic 5-Panel',
    mode: 'comic',
    description: 'Asymmetric rhythmic grid with hero anchor and rapid reaction cuts.',
    panelCount: 5,
    buildPanels: (prev = []) => [
      makePanel(0, 3, 3, 60, 36, 'Panel 1 — Lead', prev[0]),
      makePanel(1, 66, 3, 31, 36, 'Panel 2 — Reaction', prev[1]),
      makePanel(2, 3, 42, 31, 55, 'Panel 3 — Vertical', prev[2]),
      makePanel(3, 37, 42, 60, 26, 'Panel 4 — Motion', prev[3]),
      makePanel(4, 37, 71, 60, 26, 'Panel 5 — Resolution', prev[4]),
    ],
  },
  {
    id: 'comic-hero-splash',
    name: 'Hero Splash Page',
    mode: 'comic',
    description: 'Full-page dramatic illustration with inset detail beat.',
    panelCount: 2,
    buildPanels: (prev = []) => [
      makePanel(0, 3, 3, 94, 94, 'Splash Art', prev[0]),
      makePanel(1, 62, 64, 31, 29, 'Inset Detail', prev[1]),
    ],
  },
  {
    id: 'storybook-facing-spread',
    name: 'Facing Storybook Spread',
    mode: 'storybook',
    description: 'Full illustration on the left folio paired with literary prose on the right.',
    panelCount: 1,
    buildPanels: (prev = []) => [
      makePanel(0, 3, 6, 46, 88, 'Spread Illustration', prev[0]),
    ],
  },
  {
    id: 'storybook-full-bleed',
    name: 'Full-Bleed Panorama',
    mode: 'storybook',
    description: 'Edge-to-edge storybook illustration with overlay narrative band.',
    panelCount: 1,
    buildPanels: (prev = []) => [
      makePanel(0, 2, 3, 96, 94, 'Panorama Spread', prev[0]),
    ],
  },
  {
    id: 'storybook-chapter-opener',
    name: 'Chapter Opener',
    mode: 'storybook',
    description: 'Framed vignette header art above an airy storybook prose column.',
    panelCount: 1,
    buildPanels: (prev = []) => [
      makePanel(0, 12, 6, 76, 48, 'Chapter Vignette', prev[0]),
    ],
  },
];

export function getTemplateById(templateId: string, mode: PageMode): LayoutTemplate {
  const exact = LAYOUT_TEMPLATES.find((t) => t.id === templateId);
  if (exact) return exact;
  return LAYOUT_TEMPLATES.find((t) => t.mode === mode) ?? LAYOUT_TEMPLATES[0];
}

export function createPageFromTemplate(
  id: string,
  pageNumber: number,
  title: string,
  mode: PageMode,
  templateId?: string,
): PageData {
  const tpl = getTemplateById(
    templateId ?? (mode === 'comic' ? 'comic-establishing-3' : 'storybook-facing-spread'),
    mode,
  );
  return {
    id,
    pageNumber,
    title,
    mode: tpl.mode,
    templateId: tpl.id,
    gutterPx: tpl.mode === 'comic' ? 12 : 0,
    backgroundColor: tpl.mode === 'comic' ? '#F6F3EC' : '#F4EFE6',
    panels: tpl.buildPanels(),
    textElements:
      tpl.mode === 'storybook'
        ? [
            {
              id: `txt-${id}-1`,
              kind: 'prose',
              x: tpl.id === 'storybook-facing-spread' ? 54 : 14,
              y: tpl.id === 'storybook-facing-spread' ? 18 : 60,
              width: tpl.id === 'storybook-facing-spread' ? 40 : 72,
              height: tpl.id === 'storybook-facing-spread' ? 62 : 30,
              text: 'Along the cedar ridge, brass lanterns swayed in the cold tide of dusk, marking the last mile to the clockmaker’s observatory.',
              tailDirection: 'none',
              fontSize: 16,
              align: 'left',
            },
          ]
        : [],
  };
}

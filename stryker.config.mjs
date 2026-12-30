import base from "@hackersandwizards/scaffolding/stryker";

export default {
  ...base,
  incremental: false,
  mutate: [
    "lib/{reveal-state,use-carousel,use-progressive-reveal,use-slide-keyboard}.ts",
    "lib/print-context.tsx",
    "catalog/brand-urls.ts",
    "catalog/usage.ts",
    "components/slides/ChartPlots.tsx",
    "lib/code-highlight.tsx",
    "lib/deck-edit.ts",
    "lib/logo.ts",
    "lib/markdown.tsx",
    "lib/narration.ts",
    "lib/presenter-sync.ts",
    "lib/section-styles.ts",
    "lib/{browser-storage,catalog-classification,closing-copy,content-block-aliases,content-redraw,figure-layout,gallery-media,link-labels,people-slides,process-layout,regular-sections,slide-aliases,slide-arrival,slide-framing,slide-input,slide-timing,slide-utils,slide-words,stage-fit,title-slide,two-column-tones}.ts",
    "lib/vite.ts",
    "scripts/pptx/{faces,lines,overflow,xml}.ts",
    "scripts/usage.ts",
  ],
  plugins: ["@stryker-mutator/vitest-runner"],
  vitest: { ...base.vitest, configFile: "vitest.mutation.config.ts", pool: "threads" },
};

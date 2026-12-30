import config from "./vitest.config";

export default {
  ...config,
  test: {
    ...config.test,
    include: [
      "test/use-{carousel,progressive-reveal,slide-keyboard}.test.tsx",
      "test/**/*.prop.test.ts",
      "test/pptx-*.test.ts",
      "test/{brand-urls,deck-edit,narration,vite}.test.ts",
    ],
  },
};

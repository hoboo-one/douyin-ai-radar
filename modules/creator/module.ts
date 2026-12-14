import { defineModule } from "@aihot/contracts/modules";

export const creator = defineModule({
  name: "creator",
  apiPaths: [
    /^\/creator(?:\/(?:app\.js|style\.css))?$/,
    /^\/creator\/studio(?:\/(?:app\.js|style\.css))?$/,
    /^\/api\/site\/creator(?:\/collect)?$/,
  ],
});

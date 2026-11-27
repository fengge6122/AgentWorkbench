import { onRequest as __api___path___js_onRequest } from "D:\\22408\\英语2\\复盘系统\\deploy\\cf\\functions\\api\\[[path]].js"
import { onRequest as ___middleware_js_onRequest } from "D:\\22408\\英语2\\复盘系统\\deploy\\cf\\functions\\_middleware.js"

export const routes = [
    {
      routePath: "/api/:path*",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api___path___js_onRequest],
    },
  {
      routePath: "/",
      mountPath: "/",
      method: "",
      middlewares: [___middleware_js_onRequest],
      modules: [],
    },
  ]
import { createElement } from "react";
import { createBrowserRouter, redirect } from "react-router";

export const router = createBrowserRouter([
  {
    // The galaxy is the whole site. Loaded on demand, so the page can paint before three.js arrives.
    path: "/",
    // black screen while the chunk downloads, so the galaxy never fades in from white
    HydrateFallback: () => createElement("div", { style: { position: "fixed", inset: 0, background: "#000" } }),
    lazy: async () => {
      const { GalaxyLanding } = await import("./components/galaxy/GalaxyLanding");
      return { Component: GalaxyLanding };
    },
  },
  {
    // every other address, old ones included, lands on the galaxy
    path: "*",
    loader: () => redirect("/"),
  },
]);

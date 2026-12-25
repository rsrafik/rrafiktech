import { createElement } from "react";
import { createBrowserRouter, redirect } from "react-router";
import { ErrorPage } from "./components/ErrorPage";

// black screen while the page starts up, so the galaxy never fades in from white
const BlackScreen = () => createElement("div", { style: { position: "fixed", inset: 0, background: "#000" } });

export const router = createBrowserRouter([
  {
    // The galaxy is the whole site. Loaded on demand, so the page can paint before three.js arrives.
    path: "/",
    HydrateFallback: BlackScreen,
    lazy: async () => {
      const { GalaxyLanding } = await import("./components/galaxy/GalaxyLanding");
      return { Component: GalaxyLanding };
    },
    // shown in place of the galaxy if it fails to download or throws
    ErrorBoundary: ErrorPage,
  },
  {
    // every other address, old ones included, lands on the galaxy
    path: "*",
    loader: () => redirect("/"),
    HydrateFallback: BlackScreen,
    ErrorBoundary: ErrorPage,
  },
]);

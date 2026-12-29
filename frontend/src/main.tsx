import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "./global.css";

import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { keepOnDevice } from "./lib/offlineCache";
import { reloadForUpdate } from "./lib/reload";
import { theme } from "./theme";

// Queries refresh when the app comes back to the screen, so what it shows after a while in the
// background (a phone's usual state) is current.
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
// Some of it is kept on this device too, so the app opens without a connection.
keepOnDevice(queryClient);

// A screen's file is gone because openVitae was updated: reload for the new version. The error
// still goes on to the error screen, which says so, for the moment until the reload (or if it
// was just tried); stopping it here would leave the screen to fail in a stranger way.
window.addEventListener("vite:preloadError", () => {
  reloadForUpdate();
});

// A new version took over while the app was open: switch to it the next time the app comes
// back on screen, when nothing is being typed. What's being logged is kept on the device.
if ("serviceWorker" in navigator) {
  let updated = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || updated) return; // the first install: this is the version already
    updated = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") window.location.reload();
    });
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          {/* Top of the screen, so messages never cover the phone tab bar; inside the router,
              so a message can link somewhere. */}
          <Notifications position="top-center" autoClose={3000} />
          <ErrorBoundary fullPage>
            <App />
          </ErrorBoundary>
        </BrowserRouter>
      </QueryClientProvider>
    </MantineProvider>
  </StrictMode>,
);

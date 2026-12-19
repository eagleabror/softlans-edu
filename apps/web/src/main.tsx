import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
// Screen stylesheets load before the global ones, in the order the app used
// before code-splitting, so the cascade does not change when screens load lazily.
import "./features/auth/MfaSecurity.css";
import "./features/students/StudentPortal.css";
import "./features/saas/Onboarding.css";
import "./features/saas/Saas.css";
import "./features/saas/SuperAdmin.css";
import { App } from "./App";
import "./styles/styles.css";
import "./styles/fonts.css";
import "./styles/design-system.css";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);

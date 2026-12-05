import { createApp } from "vue";
import "@m3e/web/theme";
import "@m3e/web/button";
import "@m3e/web/icon";
import "@m3e/web/icon-button";
import "@m3e/web/checkbox";
import "@m3e/web/shape";
import "@m3e/web/loading-indicator";
import AutofillPickerApp from "./AutofillPickerApp.vue";
import "../styles.css";
import "../responsive.css";
import "../material.css";
import "../nothing.css";
import "../m3e-expressive.css";
import "./autofill-picker.css";
import "../lib/action-button-layout";
import "../lib/m3e-motion-a11y";
import { installMaterialControls } from "../lib/material-controls";
import { initializeI18n, tr } from "../i18n";

void initializeI18n().then(() => {
  document.title = `Monica · ${tr("选择其他账号")}`;
  createApp(AutofillPickerApp).use(installMaterialControls).mount("#autofill-picker-root");
});

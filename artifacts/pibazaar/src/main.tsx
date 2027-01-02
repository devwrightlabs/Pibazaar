import { installHistoryTracking } from './lib/inAppHistory'
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

installHistoryTracking()
createRoot(document.getElementById("root")!).render(<App />);

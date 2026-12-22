import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({base:"./",plugins:[react(),tailwindcss()], build:{outDir:"dist",rollupOptions:{input:{index:resolve("index.html"),pet:resolve("pet.html"),tauri:resolve("tauri.html"),tauriFixture:resolve("tauri-fixture.html")}}}});

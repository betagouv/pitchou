import { writable } from "svelte/store";

// Group saves can finish after Back. Client-side lists load outside SvelteKit's load functions.
export const groupRevision = writable(0);

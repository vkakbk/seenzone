export type Look = "dark" | "light" | "auto";
/** Set before anything is drawn, so a light page never flashes dark. Kept in this browser only. */
export const LOOK_SCRIPT = `try{var l=localStorage.getItem("look");if(l==="light"||l==="auto")document.documentElement.dataset.look=l}catch(e){}`;

/** Dónde van los sellos, menús y ventanas que se pintan por encima del juego (createPortal):
 *  #overlays, junto a #root dentro de #app (así, con «Pantalla: CRT», también pasan por
 *  el shader). */
export const overlayRoot = (): HTMLElement => document.getElementById('overlays') ?? document.body;

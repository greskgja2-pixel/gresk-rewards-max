/**
 * Página de doação – Gresk Rewards MAX
 * Mostra só as opções configuradas em constants.js → CREATOR_LINKS.
 */
import { CREATOR_LINKS } from "../utils/constants.js";

const el = document.getElementById("options");
const parts = [];

if (CREATOR_LINKS.pix) {
  parts.push(`<button class="opt pix" id="pixBtn">
    <span>⚡ Pix (sem taxa) – toque para copiar a chave</span>
    <code id="pixKey"></code>
    <small id="pixMsg">Cole no app do seu banco em Pix → Pagar com chave</small>
  </button>`);
}
if (CREATOR_LINKS.mercadoPago) {
  parts.push(`<a class="opt mp" href="${CREATOR_LINKS.mercadoPago}" target="_blank" rel="noopener">💙 Doar com Mercado Pago</a>`);
}
if (CREATOR_LINKS.paypal) {
  parts.push(`<a class="opt paypal" href="${CREATOR_LINKS.paypal}" target="_blank" rel="noopener">🅿️ Doar com PayPal</a>`);
}

el.innerHTML = parts.length ? parts.join("") : `<p class="empty">Nenhuma forma de doação configurada ainda.</p>`;

const pixBtn = document.getElementById("pixBtn");
if (pixBtn) {
  document.getElementById("pixKey").textContent = CREATOR_LINKS.pix;
  pixBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(CREATOR_LINKS.pix);
    document.getElementById("pixMsg").textContent = "✔ Chave copiada! Agora cole no app do seu banco.";
  });
}

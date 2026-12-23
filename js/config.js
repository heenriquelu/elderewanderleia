/* =========================================================================
   CONFIGURAÇÃO CENTRAL DO CÓDIGO
   -------------------------------------------------------------------------
   Os dados da loja (produtos, textos, WhatsApp, endereço...) NÃO ficam aqui:
   eles ficam nos arquivos da pasta /data e podem ser editados pelo painel
   administrativo (#admin). Aqui ficam apenas chaves técnicas.
   ========================================================================= */

/**
 * Liga/desliga o painel administrativo acessado por  .../#admin
 *  - true  → o painel abre normalmente.
 *  - false → o painel não é carregado e #admin mostra "acesso indisponível".
 *
 * Isto controla apenas a DISPONIBILIDADE da interface. Quem protege o site é
 * o TOKEN do GitHub: só quem tiver um token com permissão de escrita no
 * repositório, configurado no próprio navegador, consegue PUBLICAR. O token
 * nunca fica neste código nem no repositório.
 */
export const ADMIN_ENABLED = true;

export const CONFIG = {
  /* Caminhos SEMPRE relativos (sem "/" no início) para funcionar no
     GitHub Pages dentro de subdiretório, ex.: usuario.github.io/loja/ */
  dataFiles: {
    store: 'data/store.json',
    products: 'data/products.json',
    categories: 'data/categories.json',
    testimonials: 'data/testimonials.json',
  },

  /* Chaves do localStorage (troque o sufixo de versão se mudar o formato) */
  storage: {
    theme: 'ew.theme',
    themeMode: 'ew.themeMode', // padrão definido no painel (system | dark | light)
    cart: 'ew.cart.v1',
    cartMeta: 'ew.cartMeta.v1',
    catalogView: 'ew.catalogView',
    draft: 'ew.admin.draft.v1',
  },

  /* Prefixo dos links individuais de produto:  #produto-<id> */
  productHashPrefix: 'produto-',

  /* Limites de segurança */
  maxQuantity: 99,
  /* Acima disso o WhatsApp pode cortar a mensagem; sugerimos copiar */
  whatsappSafeLength: 3500,

  /* Chave do código de verificação do pedido (js/ordercode.js).
     Trocar esta frase invalida os códigos já enviados. Como o site é
     público, ela não é segredo absoluto: por isso a página verificar.html
     também recalcula o valor pelo catálogo. */
  orderCodeKey: 'elder-wanderleia-aliancas::verificacao-de-pedido::v1',

  /* Página de conferência usada pelo atendente */
  verifyPage: 'verificar.html',
};

/* Opcionais "sim/não" do produto, com valor adicional (escolhidos por aliança).
   `id` é a chave em options/productDefaults. A ORDEM entra no código de
   verificação do pedido: acrescente novos no fim e não reordene. */
export const EXTRAS = [
  { id: 'steelLining', label: 'Forro Inox' },
  { id: 'brightStone', label: 'Pedra brilhante' },
];

/* Nome dos arquivos ao exportar pelo painel (devem coincidir com dataFiles) */
export const DATA_KEYS = ['store', 'products', 'categories', 'testimonials'];

# Elder & Wanderléia Alianças — Site e catálogo

Site institucional com catálogo interativo de alianças e anéis feitos de moedas antigas.
O visitante escolhe e personaliza as peças, monta um pedido e o envia pelo **WhatsApp**.

> **Nenhum pagamento é feito pelo site.** É uma vitrine com configuração de pedidos: não há
> cadastro, backend, banco de dados ou custo de hospedagem.

Endereço previsto: **https://heenriquelu.github.io/elderewanderleia/**

---

## ⚠️ Dados de demonstração (substituir antes de divulgar)

| O que | Situação atual |
|---|---|
| Endereço e horários | **Fictícios** (marcados como demonstração) |
| WhatsApp | **Modo demonstração**: o WhatsApp abre sem destinatário |
| Instagram | Link genérico de demonstração |
| Textos "Sobre" e processo | Provisórios (marcados com `[Provisório]`) |
| 3 produtos (`alianca-001`, `anel-001`, `especial-001`) | Demonstrativos (`"demo": true`) |
| Fotos dos produtos, hero e "Sobre" | **Ilustrativas** de terceiros com licença livre (créditos abaixo). Não são peças da empresa |
| Fotos da loja | Espaços reservados (SVG "Foto em breve") |
| Depoimentos | **Exemplos não reais** (SVG com o selo "EXEMPLO") |
| Logo | **Oficial** (fornecida pela empresa) |

Tudo isso pode ser trocado pelo painel administrativo (`#admin`).

### Créditos das fotos ilustrativas
- Anéis de moeda (`demo-anel-moeda-*`, `demo-modelo-especial-1`, `demo-hero`, `demo-processo`):
  **jumpinjimmyjava / Flickr**, licença **CC BY 2.0**. Exige crédito, que já aparece no site.
- Alianças (`demo-alianca-*`, `demo-sobre`): Wikimedia Commons / Unsplash, **CC0 (domínio público)**.

Ao trocar pelas fotos reais, apague esses arquivos e os créditos deixam de aparecer sozinhos.

---

## Tecnologias

- HTML5, CSS3 e JavaScript puro (ES Modules), sem frameworks e sem etapa de build.
- Dados em arquivos JSON (`data/`).
- Hospedagem estática no GitHub Pages.
- Única dependência externa: fontes do Google Fonts (Cormorant Garamond e Manrope).

## Estrutura de pastas

```
/
├── index.html            Página única (landing page)
├── verificar.html        Conferência de pedidos pela loja (código / QR code)
├── .nojekyll             Faz o GitHub Pages servir os arquivos como estão
├── assets/
│   ├── images/
│   │   ├── products/     Fotos dos produtos
│   │   ├── store/        Fotos da loja física
│   │   ├── testimonials/ Prints de depoimentos
│   │   ├── hero/         Foto principal do topo
│   │   ├── about/        Fotos da seção "Sobre"
│   │   └── og-image.jpg  Imagem de compartilhamento (WhatsApp, Facebook…)
│   ├── videos/products/  Vídeos curtos dos produtos (MP4, até 25 MB cada)
│   ├── logo/             Logotipos
│   └── icons/            Favicon e ícones
├── css/
│   ├── themes.css        Cores dos temas claro e escuro
│   ├── styles.css        Base e seções
│   ├── components.css    Botões, cards, modal, carrinho…
│   ├── responsive.css    Ajustes por tamanho de tela
│   └── admin.css         Painel (carregado só em #admin)
├── js/
│   ├── config.js         ADMIN_ENABLED e chaves técnicas
│   ├── app.js            Inicialização e rotas (#produto-…, #admin, #pedido)
│   ├── data.js           Carrega e valida os JSON
│   ├── sections.js       Hero, Sobre, Como funciona, Loja, Depoimentos, Contato, Rodapé
│   ├── catalog.js        Filtros, busca, ordenação e cards
│   ├── product.js        Detalhes, galeria, lightbox e personalização
│   ├── cart.js           Carrinho (localStorage)
│   ├── order.js          Preços e montagem da mensagem
│   ├── whatsapp.js       Link wa.me
│   ├── theme.js          Tema claro/escuro
│   ├── admin.js          Painel administrativo
│   ├── github.js         Publicação direta no repositório (API do GitHub)
│   ├── ordercode.js      Código de verificação do pedido (AES-GCM)
│   ├── qrcode.js         Gerador de QR code (sem bibliotecas)
│   ├── verify.js         Página verificar.html
│   ├── media.js          Otimização de fotos e favicon no navegador
│   ├── zip.js            Gera/lê o .zip de backup (sem bibliotecas)
│   └── utils.js          Funções auxiliares
└── data/
    ├── store.json        Empresa, contatos, endereço, horários, textos, configurações
    ├── products.json     Produtos
    ├── categories.json   Categorias
    └── testimonials.json Depoimentos
```

---

## Testar no computador

Abrir o `index.html` com dois cliques **não funciona**: o navegador bloqueia a leitura dos
arquivos JSON. Use um servidor local:

```bash
cd elder_e_wanderleia
python3 tools/servidor.py
```

Depois acesse **http://localhost:8765**. Esse servidor desliga o cache do navegador, então cada
recarga já mostra a versão mais recente dos arquivos. Com `python3 -m http.server` o navegador
pode continuar mostrando arquivos antigos.

No site publicado, o GitHub Pages guarda os arquivos em cache por até 10 minutos. Depois de
publicar, quem já tinha o site aberto pode precisar recarregar com Ctrl+Shift+R (ou
Cmd+Shift+R no Mac).

---

## Painel administrativo — tudo pelo próprio site

O painel roda **no próprio site publicado**, sem servidor:
**https://heenriquelu.github.io/elderewanderleia/#admin**

Funciona no computador e no celular. Por ele você configura **tudo**:
- WhatsApp que recebe os pedidos, Instagram, endereço, horários e link do Maps;
- textos do topo, "Sobre", processo, "Como funciona" e aviso de pagamento;
- produtos (fotos, descrições, categorias, tamanhos, acabamentos, gravação e preços);
- categorias, depoimentos e fotos da loja;
- logo, favicon, imagem de compartilhamento, título e descrição para o Google, e tema padrão.

### Como publicar
1. Edite o que quiser. Tudo fica salvo como **rascunho neste navegador**; os visitantes ainda
   não veem.
2. (Opcional) Clique em **Prévia** para ver o site com as alterações.
3. Clique em **Publicar**. O painel grava os arquivos e as fotos **direto no repositório do
   GitHub**, em um único commit.
4. Em 1–2 minutos o GitHub Pages atualiza o site. O próprio painel avisa quando terminar.

As fotos escolhidas no computador ou no celular são **otimizadas automaticamente**
(até 1600 px, formato WebP) antes do envio. Se a aba fechar antes de publicar, elas ficam
guardadas no navegador.

**Vídeos dos produtos** (Produtos → editar → Vídeos). Aparecem na galeria, depois das fotos:
- **Vídeo curto**: arquivo MP4 de até **25 MB** enviado ao site (ideal: 5–30 s, 720p/1080p).
  Toca sozinho, sem som e em loop; ao clicar abre ampliado, com som e controles. O painel não
  recomprime o vídeo: se passar de 25 MB, encurte ou exporte em resolução menor (ex.: CapCut).
  Vídeos HEVC do iPhone podem não abrir em todos os navegadores: use “Mais compatível” em
  Ajustes → Câmera → Formatos, ou exporte em MP4 (H.264). A capa é gerada automaticamente.
- **Link do YouTube/Vimeo**: para vídeos longos. O player só carrega quando o visitante clica.

### Conectar o painel ao GitHub (uma vez por aparelho)
O painel precisa de um **token de acesso** do GitHub para gravar no repositório:

1. Entre no GitHub com a conta dona do site e abra
   <https://github.com/settings/personal-access-tokens/new>.
2. **Token name:** "Painel do site". **Expiration:** 90 dias ou 1 ano.
3. **Repository access:** "Only select repositories", e escolha `elderewanderleia`.
4. **Permissions → Repository permissions → Contents:** "Read and write". Não marque mais nada.
5. **Generate token**, copie o código (`github_pat_…`) e cole em
   **Painel → Publicar no site → Conexão com o GitHub**.
6. Clique em **Salvar e testar conexão**.

**Segurança**
- O token fica salvo **somente no navegador** de quem administra. Ele nunca vai para o site
  nem para o repositório.
- Sem token, qualquer pessoa pode abrir o `#admin` e mexer no rascunho do **próprio**
  navegador, mas **não consegue publicar nada**.
- Não use "Lembrar neste aparelho" em computadores compartilhados.
- Se o token vazar, apague-o em <https://github.com/settings/personal-access-tokens> e gere
  outro. Quando ele expirar, o painel avisa; basta gerar um novo.

### Liberar ou bloquear o painel
Em `js/config.js`:

```js
export const ADMIN_ENABLED = true;   // painel liberado em #admin
export const ADMIN_ENABLED = false;  // #admin mostra "Acesso indisponível"
```

Com `false`, o código do painel nem é baixado pelo navegador. Só quem tem acesso ao
repositório consegue mudar esse valor: edite o arquivo no GitHub (ícone de lápis → Commit) e,
em 1–2 minutos, o site atualiza. Recomendação: deixe `false` e só mude para `true` quando for
editar.

### Visualização do catálogo
O catálogo tem dois modos: **grade** (padrão; foto, nome e descrição curta, 2 colunas no
celular) e **lista** (detalhes e botões em cada produto). O visitante troca pelo botão ao lado
da ordenação, e a escolha dele fica salva no aparelho. O padrão é definido em
**Painel → Configurações gerais → Catálogo**.

### Backup
Em **Painel → Backup (exportar/importar)** você baixa um `.zip` com todos os dados e pode
restaurá-lo depois. O backup também serve para publicar manualmente, sem o token:
substitua os arquivos da pasta `data/` no repositório.

---

## Manutenção manual (editando os JSON)

### Configurar o WhatsApp
Em `data/store.json`:
```json
"contact": {
  "whatsapp": "5531999999999",
  "whatsappDisplay": "(31) 9 9999-9999",
  "whatsappDemo": false
}
```
Formato: `55` + DDD + número, **só dígitos**. Enquanto `whatsappDemo` for `true`, o WhatsApp abre
sem destinatário (modo demonstração).

### Atualizar endereço e Instagram
Em `data/store.json`, edite os blocos `address` (inclua `mapsUrl` com o link do Google Maps
e mude `"demo": false`), `hours` e `contact.instagram` / `contact.instagramUrl`.

### Adicionar um produto
Copie um produto existente em `data/products.json`, mude o `id` (único, minúsculas e hífen;
vira o link `#produto-<id>`) e ajuste:

| Campo | Significado |
|---|---|
| `category` | `id` de uma categoria em `categories.json` |
| `availability` | `available`, `on-demand` ou `unavailable` |
| `images` | lista de fotos. A primeira é a principal. Informe `width` e `height` |
| `videos` | lista de vídeos (após as fotos): `{ "type": "file", "src": "assets/videos/products/x.mp4", "poster": { "src": "..." }, "title": "" }` ou `{ "type": "youtube", "url": "https://youtu.be/...", "title": "" }` |
| `options.allowUnit` / `allowPair` | permite unidade e/ou par |
| `options.sizes` | `"default"` (usa o padrão) ou `{ "mode": "custom", "list": [{ "size": "14", "add": null }], "allowUnknownSize": true }` |
| `options.widths` | largura em mm. Ausente ou `{ "mode": "none" }` = não exibe. `"default"` usa o padrão. `{ "mode": "custom", "list": [{ "width": "4", "add": null }], "addPer": "unit" }` |
| `options.finishes` | `"default"`, `{ "mode": "none" }` ou `{ "mode": "custom", "list": [{ "id": "polido", "label": "Polido", "add": 30 }] }` |
| `options.engraving` | `"default"`, `{ "mode": "none" }` ou `{ "mode": "custom", "enabled": true, "maxLength": 20, "perPiece": true, "price": 15 }` |
| `options.steelLining` / `options.brightStone` | Forro Inox / Pedra brilhante. Ausente ou `"default"` = usa o padrão, `{ "mode": "none" }` ou `{ "mode": "custom", "enabled": true, "price": 40, "pricePer": "unit", "showDescription": true, "description": "" }` |
| `pricing` | `{ "mode": "consult", "label": "" }` (sem preço) ou `{ "mode": "price", "unit": 300, "pair": 550 }` |
| `active`, `featured`, `demo` | ativo no site, destaque, selo "Demonstração" |

**Entrega:** cada item do pedido tem o campo obrigatório "Entrega", com as opções
"Retirar na loja" e "Combinar envio pelo WhatsApp". As opções valem para todos os produtos e
são configuradas em `productDefaults.delivery` (ou **Painel → Padrões dos produtos →
Entrega**): cada uma pode ser desligada e ter nome e explicação próprios. A entrega
escolhida vai na mensagem do WhatsApp e no código de verificação.

**Aviso de pagamento:** "Nenhum pagamento é feito pelo site" aparece na tela de cada produto
(acima do botão de adicionar), no carrinho e na faixa **"Pagamento e entrega"**, logo abaixo
do topo do site (`store.json → paymentInfo`, editável em **Informações da empresa**).

**Largura (mm):** funciona como a numeração. Cada aliança do par tem a sua largura, cada
largura pode ter acréscimo (por unidade ou por par) e o padrão fica em
`productDefaults.widths`. Por ser opcional, o campo só aparece nos produtos em que
**"Exibir o campo Largura"** estiver ligado no cadastro. A largura escolhida vai na mensagem
do WhatsApp ("Largura peça 1: 4 mm") e aparece na página de conferência.

**Forro Inox e Pedra brilhante:** opcionais que o cliente liga ou desliga em cada aliança.
O padrão fica em `productDefaults.steelLining` e `productDefaults.brightStone` e vem
**desativado**: ao ativá-lo em **Painel → Padrões dos produtos**, o campo aparece em todos os
produtos que usam o padrão. Cada produto também pode personalizar ou desativar o campo. O
valor adicional é cobrado por unidade ou por par, e a descrição embaixo do campo pode ser
exibida ou não. A escolha vai na mensagem do WhatsApp e no código de verificação.

**Padrões dos produtos** (`store.json → productDefaults`, ou **Painel → Padrões dos produtos**):
numerações, acabamentos e gravação usados por todo produto marcado como `"default"`. Mudar o
padrão muda todos esses produtos de uma vez. No cadastro do produto, “Personalizar” cria uma
cópia do padrão só para ele.

**Preços.** `add` (numeração e acabamento) e `price` (gravação) são acréscimos. Vazio
significa sem acréscimo. Cada acréscimo tem uma forma de cobrança:
- `"unit"` (**por unidade**): no par, cobra de cada aliança, ou seja, 2×.
- `"pair"` (**por par**): cobra uma vez só. Para numerações, se as duas alianças tiverem
  acréscimo, vale o maior.

A forma de cobrança fica em `sizesAddPer` / `sizes.addPer`, em `finishes[].per`, em
`engraving.pricePer`, `steelLining.pricePer` e `brightStone.pricePer`.

Total do item = preço base (`unit` ou `pair`; `pair` vazio = 2× `unit`) + acréscimos.

Exemplo, num par por R$ 380:
- acabamento +R$ 30 por unidade;
- aros 20 e 32, com o 32 em +R$ 20;
- gravação de R$ 15 em uma aliança.

Total: 380 + 60 + 20 + 15 = **R$ 475**. Se o acabamento fosse cobrado por par, seria R$ 445.

Os acréscimos só aparecem para o cliente em produtos “Com preço”. Se o cliente escolher “Não
sei minha numeração” e houver acréscimos por aro, o valor fica “a confirmar”. Os modos antigos
(`none`, `info`, `fixed`, `computed`) continuam sendo lidos.

O total do pedido só aparece se **todos** os itens tiverem preço calculável.

### Adicionar uma categoria
Em `data/categories.json`, adicione `{ "id": "nova", "name": "Nova", "active": true, "order": 4 }`.
Os filtros do catálogo são gerados sozinhos.

### Adicionar um depoimento
1. Coloque o print em `assets/images/testimonials/` (nome sem espaços nem acentos).
2. Em `data/testimonials.json`, adicione
   `{ "id": "cliente-1", "image": { "src": "assets/images/testimonials/cliente-1.jpg", "alt": "Depoimento de cliente", "width": 800, "height": 1400 }, "active": true }`.
3. **Antes de publicar**, confira se o print não mostra telefone, nome completo, foto de perfil ou
   outros dados pessoais sem autorização. Não edite o conteúdo da conversa.
4. Remova os exemplos (`exemplo-1`, `exemplo-2`, `exemplo-3`) quando houver depoimentos reais.

### Trocar fotografias
- Formato recomendado: **WebP** ou JPG, lado maior de ~1600 px, até ~300 KB.
  Para converter: `cwebp -q 82 -resize 1600 0 foto.jpg -o foto.webp`, ou o site squoosh.app.
- Nomes **em minúsculas, sem espaços e sem acentos**. O GitHub Pages diferencia `Foto.JPG` de
  `foto.jpg`: o nome no JSON precisa ser idêntico ao do arquivo.
- Use sempre caminhos relativos (`assets/images/...`), **sem `/` no início**.

### Atualizar a logo
Substitua `assets/logo/logo-horizontal.webp` (e o `.png`) mantendo o nome, ou aponte
`company.logo` / `company.logoDark` em `store.json` para o novo arquivo. Use fundo transparente.
Favicon: `assets/icons/favicon-48.png`, `icon-512.png` e `apple-touch-icon.png`.

### Cores e tema padrão
Cores em `css/themes.css`. O tema com que o site abre é escolhido em **Painel → Identidade
visual → Tema do site**, ou em `store.json → settings.themeMode`:
- `"system"`: segue o claro/escuro do aparelho do visitante;
- `"dark"`: sempre escuro;
- `"light"`: sempre claro.

O visitante pode trocar pelo botão ☀/☾ do topo, e a escolha dele fica salva no aparelho. Ao
publicar, o painel grava o modo também no script do `<head>` do `index.html` e do
`verificar.html` (linha `EW_THEME_MODE`), para o site já abrir no tema certo, sem piscar.

### Compartilhamento (Open Graph)
Título, descrição, imagem e endereço de compartilhamento são editados em
**Painel → Configurações gerais → Site e SEO**. Ao publicar, o painel atualiza sozinho o
`<head>` do `index.html`.

---

## Publicar no GitHub Pages

1. Crie um repositório chamado **`elderewanderleia`** na conta `heenriquelu` (público).
2. Envie todos os arquivos desta pasta para a branch `main`
   (pelo site do GitHub, em "Add file → Upload files", ou com git):
   ```bash
   git init
   git add .
   git commit -m "Site Elder & Wanderléia Alianças"
   git branch -M main
   git remote add origin https://github.com/heenriquelu/elderewanderleia.git
   git push -u origin main
   ```
3. No repositório: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   branch **`main`**, pasta **`/ (root)`**, e clique em **Save**.
4. Em 1–2 minutos o site estará em **https://heenriquelu.github.io/elderewanderleia/**.

Atualizações seguintes: substitua os arquivos e faça commit. O GitHub Pages guarda cache por
até ~10 minutos. Se a mudança não aparecer, aguarde ou recarregue com Ctrl+Shift+R.

**Domínio próprio** (opcional): Settings → Pages → Custom domain. Depois atualize o
"Endereço completo do site" no painel (Configurações gerais) e publique.

---

## Conferência do valor do pedido

O cliente pode editar o texto antes de enviar pelo WhatsApp. Por isso cada mensagem termina
com um **código de verificação** (`EW-…`). Ele guarda, criptografados, os itens e o valor
calculado pelo site.

**Como o atendente confere**
1. Abra **verificar.html**, pelo botão "Conferir pedido (uso da loja)" no rodapé do site. O
   endereço não vai na mensagem do cliente: salve-o nos favoritos do celular da loja.
2. Cole o código. Também dá para colar a mensagem inteira.
3. A página mostra:
   - se o código é válido;
   - os itens;
   - o **valor calculado pelo site** no momento do pedido;
   - o valor pelos preços atuais do catálogo.
4. Compare com o "Valor estimado" escrito na mensagem. Se for diferente, a mensagem foi
   alterada.

**Na loja, sem WhatsApp:** na revisão do pedido, o cliente toca em **"Está na loja? Mostrar QR
code"**. O atendente lê o código com a câmera do celular e a página de conferência abre com o
pedido completo por escrito. Há também o botão "Copiar pedido em texto".

**Segurança, de forma honesta**
- Qualquer alteração no código faz a verificação falhar, porque o AES-GCM detecta
  adulteração.
- O site é estático, então a chave (`orderCodeKey` em `js/config.js`) fica no código público.
  Alguém com conhecimento técnico poderia gerar um código próprio. Por isso a página também
  **recalcula o valor pelos preços atuais do catálogo** e mostra os itens: um código forjado
  não consegue mostrar um preço falso para os itens que contém.
- Pedido sem código ou com código inválido: não confie no valor escrito.
- Trocar `orderCodeKey` invalida os códigos já enviados.

## Seções "Numeração" e "Dúvidas frequentes"

Editáveis em **Painel → Medidas do dedo** e **Painel → Dúvidas frequentes**:
- **Vídeo (opcional) no passo a passo:** cole um link do YouTube (incluindo Shorts) ou do
  Vimeo e o vídeo aparece dentro do site. O player só carrega quando o visitante clica em
  assistir. Outros links (Instagram, TikTok…) aparecem como botão "Assistir ao vídeo".
- **Numeração:** medir na loja, medir numa joalheria de confiança e um passo a passo para medir
  em casa. Os passos têm título, descrição e uma foto opcional.
- **Dúvidas:** lista de perguntas e respostas, com ordem ajustável.

Cada seção pode ser escondida. As respostas das dúvidas vêm como **texto provisório**, com o
selo "Respostas provisórias". Revise com as informações reais (material, garantia, prazos) e
desligue o selo no painel.

## Links úteis do site

| Link | Abre |
|---|---|
| `#catalogo` | Catálogo |
| `#produto-alianca-001` | Detalhes de um produto (compartilhável) |
| `#pedido` | Carrinho |
| `#medidas` / `#duvidas` | Seções de numeração e dúvidas frequentes |
| `verificar.html` | Conferência de pedido (uso da loja) |
| `#admin` | Painel administrativo (se habilitado) |
| `?preview=1` | Prévia do rascunho do painel (só no navegador que o criou) |

## Validação realizada

Testes feitos em navegador automatizado (Chromium):
- Sem rolagem horizontal em 375, 390, 768, 1366 e 1920 px, nos dois temas.
- Tema alternado, persistido e respeitando o sistema na primeira visita.
- Catálogo: filtro, busca, ordenação e estado vazio.
- Personalização: unidade/par, numeração por peça, gravação individual ou compartilhada, validação.
- Carrinho: adicionar, editar, remover, limitar quantidade, persistir, descartar dados corrompidos.
- Mensagem do WhatsApp com acentos e símbolos (`ç ã é " & # + %`) codificada corretamente.
  O carrinho não é apagado após o envio, e existe o botão "Copiar mensagem".
- Links diretos de produto, inclusive inexistentes.
- Painel: CRUD, rascunho, aviso ao sair, prévia, exportação .zip, importação com validação.
- Publicação direta, testada contra uma API do GitHub simulada: um único commit com JSON,
  fotos otimizadas em WebP e `index.html` atualizado. Também testados: token inválido,
  fotos pendentes preservadas após recarregar e geração de favicon.
- `ADMIN_ENABLED = false`: o painel não é carregado.
- Funcionamento em subdiretório (simulação do GitHub Pages).

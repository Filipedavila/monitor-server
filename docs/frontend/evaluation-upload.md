# Frontend: upload de relatórios da extensão AccessMonitor

Apenas para o AMS. Permite juntar a uma página uma avaliação feita com a extensão do Chrome
(ficheiro `export_<site>_<dd-mm-aaaa>.json`).

Base: `/evaluations/website/:websiteId/page/:pageId/uploads`

| Pedido | Quem | Resposta |
|---|---|---|
| `POST {base}` | `ADMIN` que pode editar o website | `201` `{ uploadId, url }` |
| `PUT {url}` (S3) | o browser, sem autenticação | `200` |
| `POST {base}/{uploadId}/complete` | `ADMIN` que pode editar o website | `202` upload |
| `GET {base}` | `ADMIN` que pode ver o website | `200` lista de uploads (últimos 50, mais recente primeiro) |

As respostas não vêm dentro de `data`.

O endpoint antigo `POST …/page/:pageId/evaluation` foi removido.

## Fluxo

```js
// ao escolher o ficheiro, não ao clicar: um duplo clique tem de levar a mesma chave
const key = crypto.randomUUID(); // só em HTTPS ou localhost; em HTTP usar a biblioteca `uuid`

// 1. pedir o URL
const { uploadId, url } = await api.post(base, null, { headers: { 'Idempotency-Key': key } });

// 2. enviar o ficheiro para o S3 (o URL é válido durante 5 minutos)
const sent = await fetch(url, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' }, // sem Authorization
  body: file, // o File tal como foi escolhido
});
if (!sent.ok) throw new Error('Falha no envio: tentar de novo desde o passo 1');

// 3. confirmar
await api.post(`${base}/${uploadId}/complete`);
```

O ficheiro tem de ser enviado **sem ser aberto nem serializado de novo**: o servidor depende da
ordem original das chaves e o `hash` é verificado.

## Repetições

O `Idempotency-Key` (opcional, um UUID) passa a ser o `uploadId`. Com a mesma chave, repetir
qualquer passo não cria uma segunda avaliação. Para enviar o mesmo ficheiro de novo **de propósito**,
gerar uma chave nova: cria uma segunda avaliação.

Convém também desativar o botão durante o envio.

## Formato de um upload

```ts
{
  uploadId: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  errorMessage: string | null;   // preenchido em FAILED
  evaluationId: number | null;   // preenchido em COMPLETED
  createdAt: string;
  updatedAt: string;
}
```

## Aviso por SSE

Evento `evaluation-upload:finished`, enviado só a quem fez o upload. É um evento com nome: ouvir
com `addEventListener`, não com `onmessage`.

```ts
{ event, uploadId, pageId, status: 'COMPLETED' | 'FAILED', errorMessage, evaluationId }
```

O aviso é uma conveniência. A fonte de verdade é o `GET`: pedir a lista ao abrir a página e ao
receber o evento.

## Erros

| Onde | Resposta | Significado |
|---|---|---|
| 1, 3, `GET` | `403` | sem permissão no website |
| 1, 3, `GET` | `404` | a página não existe nesse website, está arquivada ou não é do AMS |
| 2 | falha de rede ou `403` do S3 | URL expirado ou S3 inacessível |
| 1, 3 | `409` | a chave já foi usada noutra página: gerar outra |
| 1 | `400` | o `Idempotency-Key` não é um UUID |
| 3 | `400` | mostrar `message`; o ficheiro foi apagado, começar de novo |

Motivos de `400` no passo 3: ficheiro não recebido, grande demais, não é um relatório da extensão,
é de outro URL, data inválida ou no futuro, não é do trimestre atual.

Depois do `202`, o ficheiro é validado por inteiro e a avaliação pode ainda ficar `FAILED`.

## No browser

- Recusar logo ficheiros acima de **15 MB** ou que não sejam `.json`.
- Mostrar o botão apenas a quem pode editar o website.

## Infraestrutura necessária

O bucket S3 tem de ter CORS a permitir `PUT` com o cabeçalho `Content-Type` a partir do endereço
do AMS (nos `template.yaml`, parâmetro `UploadAllowedOrigins`, por omissão `*`), e convém uma regra
de expiração para o prefixo `evaluations_upload/` (7 dias). O browser,
através da VPN, tem de conseguir chegar a `https://<bucket>.s3.<região>.amazonaws.com`.

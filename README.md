# Continental Barbearia

Site institucional responsivo construído com Next.js, React, TypeScript e GSAP/ScrollTrigger, com agendamento persistido em Supabase e painel administrativo protegido.

## Requisitos

- Node.js 20.9 ou superior
- npm

## Desenvolvimento local

```bash
npm install
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000). Comandos adicionais:

```bash
npm run lint
npm run build
npm start
```

## Banco de dados e painel

Siga [DATABASE_SETUP.md](./DATABASE_SETUP.md) para criar o projeto Supabase, aplicar as migrations, configurar as variáveis e cadastrar o proprietário. O painel fica em `/admin/login`.

## Publicação no Vercel

Consulte [DEPLOY_VERCEL.md](./DEPLOY_VERCEL.md) para importar este repositório e publicar o site.

## Conteúdo e operação

Os serviços, preços, barbeiro Eduardo Souza e endereço foram definidos com os dados fornecidos. O banco inicia com horário de segunda a sábado, das 09h às 20h. As reservas ficam com status "Aguardando" até o proprietário confirmá-las no painel. O sistema ainda não envia confirmações por e-mail ou WhatsApp.

Fontes das fotos: [IMAGE_SOURCES.md](./IMAGE_SOURCES.md). A logo transparente também é usada como favicon e ícone para dispositivos Apple.

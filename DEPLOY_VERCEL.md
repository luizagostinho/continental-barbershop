# Publicar no Vercel

Este projeto usa Next.js e pode ser implantado no Vercel sem adaptadores adicionais.

## Antes da primeira publicação

1. Envie o repositório `barbearia` para a sua conta GitHub.
2. Entre em [vercel.com/new](https://vercel.com/new) e conecte sua conta GitHub, se necessário.
3. Escolha **Import Git Repository** e selecione `barbearia`.
4. Na configuração do projeto, confirme:
   - **Framework Preset:** Next.js
   - **Root Directory:** `./`
   - **Build Command:** `npm run build` (detecção automática)
   - **Install Command:** `npm install` (detecção automática)
   - **Output Directory:** padrão do Next.js
5. Clique em **Deploy**. O Vercel fornecerá uma URL `*.vercel.app` quando o deploy terminar.

Configure `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` em **Settings → Environment Variables** para Production e Preview. Veja [DATABASE_SETUP.md](./DATABASE_SETUP.md) para criar o banco e autorizar o proprietário. Não use a `service_role` key no Vercel para este app.

## Atualizações futuras

Depois de importar o projeto uma vez, cada push para a branch principal gera um novo deploy de produção. Pushes para outras branches podem gerar previews para revisão.

## Domínio próprio

No projeto Vercel, abra **Settings → Domains**, adicione o domínio e configure os registros DNS mostrados pelo Vercel no provedor onde o domínio foi registrado.

## Checklist antes de divulgar

- Confira os horários de funcionamento na tabela `business_hours` do Supabase.
- Confira preços, duração e disponibilidade com a barbearia.
- Crie o usuário do proprietário e associe-o à tabela `barber_admins`.
- Revise a localização exibida no Google Maps.
- Se necessário, conecte notificações de confirmação por WhatsApp ou e-mail.
- Confira o deploy de produção em desktop e celular.

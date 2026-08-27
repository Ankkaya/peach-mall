# peach-mall mobile

The mobile client uses the target `/mall` API as its sole contract. The
checked-in `src/api/openapi.mall.json` and `src/api/schema.d.ts` artifacts are
generated from the target backend Nest Swagger document; `src/api.ts` is the runtime adapter and unwraps the
backend's `{ code, message, data }` envelope.

Tenant selection is injected through the public `VITE_TENANT_CODE`. The
backend resolves that code to a tenant and the mobile client never submits an
internal numeric tenant ID. Customer access and refresh tokens are kept
separate from management-user tokens, and a 401 triggers one serialized
refresh attempt before clearing credentials.

Regenerate the contract after changing a Mall controller or DTO:

```sh
cd backend
corepack pnpm openapi:mall
cd ../mobile
corepack pnpm generate:api
```

`src/api/generated.ts` retains the client-facing response models that Swagger
cannot infer from undecorated controller return types; transport paths and
request DTO schemas come from the generated OpenAPI files.

The app contains the home/category/search/product, cart/checkout/payment,
orders, coupon, balance, address and review flows. `build:weixin:dry-run` and
`upload:dry-run` are safe CI checks; production AppID and upload credentials
must be injected through environment/secret management.

For local development:

```sh
pnpm install
VITE_API_BASE_URL=http://localhost:3001 VITE_TENANT_CODE=demo-shop pnpm dev
```

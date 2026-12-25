// `aio app build` generates config.json, so it is absent on a clean checkout.
declare module "*/config.json" {
  const actionUrls: Record<string, string>;
  export default actionUrls;
}

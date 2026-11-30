// JSTS ships loose generated typings with deep paths; all access goes through src/geom/jsts.ts,
// which exposes a typed API on plain coordinate arrays. Deep imports are typed as `any` here.
declare module 'jsts/org/locationtech/jts/*' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const value: any;
  export default value;
}

# cli

`trace-convenience`: film strips and comparisons from Chrome DevTools traces, on the command line. It draws the same pictures as the web app, from the same `trace-core` layouts and painters, with [`@napi-rs/canvas`](https://github.com/Brooooooklyn/canvas) instead of a browser, so it runs in CI.

```sh
trace-convenience film-strip trace.json --start navigation-start --end mark:content-stable \
  --interval 500 --marker lcp --out strip.png

trace-convenience compare today.json cached.json.gz \
  --label "Today" --label "Cached" \
  --start mark:navigation-start --end mark:content-stable \
  --title "Listing → detail page (mid-tier phone, 4× CPU, Slow 4G)" --theme dark --out compare.png
```

- The format follows `--out`: `.png` or `.gif`.
- Traces may be gzipped (`.json.gz`); they are recognised by their content, not their name.
- `--json` prints the frame times and the resolved event times, so a script can check them. Event times are in ms from each trace's first screenshot; frame and marker times are in ms from the start of the strip.
- A trace that lacks the start or end fails the run with exit code 1 and lists what it has. Mistakes in the command line exit with 2.
- `trace-convenience --help` lists every option.

In the workspace, run it from source with `vpx packages/cli/src/cli.ts <command> ...`, or build it with `vp run @trace-convenience/cli#build` and run `node packages/cli/dist/cli.mjs`. The build bundles `trace-core`, whose workspace exports point at TypeScript source.

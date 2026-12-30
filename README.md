# Galley Graph

Draw architecture diagrams and flows by hand, without having to draw. It runs on your computer and keeps every graph as a file in a folder.

![An order service drawn in Galley Graph, with the icon groups on the left and the style panel on the right](docs/screenshot.png)

The pen, colours and icons come from [Galley](https://github.com/cyruspastelero/galley), which draws the same style from Mermaid in your docs. Here you place things yourself.

## Start it

You need [Node.js](https://nodejs.org) 22 or later. There is nothing to install.

```sh
git clone https://github.com/cyruspastelero/galley-graph.git
cd galley-graph
npm start
```

Your browser opens at `http://127.0.0.1:4480`.

## Draw

| To | Do this |
|---|---|
| Add a step | Double-click the canvas, or click a shape or icon on the left |
| Add a connected step | Select a shape and click one of its blue + buttons |
| Join two shapes | Drag a blue + onto the other shape |
| Write on a shape or an arrow | Double-click it |
| Line everything up | **Tidy →** or **Tidy ↓** |
| Move around | Scroll, or hold Space and drag. Pinch or ⌘ scroll zooms |

Click a shape or an arrow to change its colour, ink, text size, icon, line and route. With nothing selected, the panel changes the whole graph: three pens, four handwriting fonts and the paper.

There are 136 icons in groups such as Frontend, Backend, Data, Network, Google Cloud, Code and Security. Search also knows other names, so `k8s` finds Google Kubernetes Engine and `jwt` finds the token.

## Your graphs

**Graphs** shows everything in your folder. Changes save by themselves, one `.graph.json` file for each graph, in `graphs/` inside this project. Git ignores that folder. To keep them somewhere else:

```sh
GRAPHS_DIR=~/Documents/graphs npm start
```

Deleted graphs move to `trash/` in the same folder. If you change one graph in two tabs, you get both versions.

## Take it elsewhere

**Export** copies or downloads a PNG, downloads an SVG with its font inside, or copies Mermaid for a Galley doc. Mermaid keeps the shapes, labels, icons, groups and arrows. It has no place for positions or your own colours.

Galley 0.8.1 knows the first 56 icons. The rest need a later version.

## Work on it

The app is plain JavaScript with no dependencies and no build step.

```sh
npm test
```

`public/src` holds the app, `library.mjs` the folder of graphs and `server.mjs` the local server, which only listens on your own computer. Set `PORT` to use another port.

## License

[Apache 2.0](LICENSE). The fonts use the SIL Open Font License 1.1, and [NOTICE](NOTICE) lists them. The Google Cloud icons are our own drawings, not Google's. This project isn't made by or affiliated with Google.

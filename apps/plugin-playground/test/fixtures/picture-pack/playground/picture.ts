// The picture fixture's scene (test/picture.dawn.test.ts): the engine's note and whiteboard on a one-column mat, and a
// note on its page. The test copies the pack away before it draws, so nothing is written here.
export default {
  mat: {
    zoom: 0.4,
    objects: [
      { type: "desk.note", x: -300, y: -110, props: { text: "buy milk", seed: 1 } },
      { type: "desk.board", x: 20, y: -170, w: 300, h: 200 },
    ],
  },
  page: {
    zoom: 0.6,
    objects: [{ type: "desk.note", x: -100, y: -100, props: { text: "call mum back", seed: 2 } }],
  },
};

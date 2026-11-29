import { useEffect } from "react";
import { useLibrary } from "./state/libraryStore";
import { DropOverlay } from "./ui/common/DropOverlay";
import { Toast } from "./ui/common/Toast";
import { Reader } from "./ui/reader/Reader";
import { Scene, SceneFront } from "./ui/scene/Scene";
import { Library } from "./ui/shelf/Library";

export function App() {
  const init = useLibrary((s) => s.init);
  const reading = useLibrary((s) => s.readerOpen);

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="app">
      <Scene paused={reading} />
      <Library />
      <SceneFront />
      <Toast />
      <DropOverlay />
      <Reader />
    </div>
  );
}

import { useRef, useState, useCallback, useEffect } from 'react';
import {
  extractDepthMap,
  detectIsJet,
  generateStereogram,
  type DepthConvention,
} from './stereogram';
import './App.css';

type ColorMapMode = 'auto' | 'grayscale' | 'jet';

interface ImageState {
  data: ImageData;
  url: string;
  name: string;
}

export default function App() {
  const [depthImg, setDepthImg] = useState<ImageState | null>(null);
  const [textureImg, setTextureImg] = useState<ImageState | null>(null);
  const [convention, setConvention] = useState<DepthConvention>('white-near');
  const [colorMap, setColorMap] = useState<ColorMapMode>('auto');
  const [mu, setMu] = useState(0.3);
  const [eyeSepFraction, setEyeSepFraction] = useState(0.125);
  const [showGuides, setShowGuides] = useState(true);
  const [guideSize, setGuideSize] = useState(12);
  const [texScale, setTexScale] = useState(1.0);
  const [texOffsetX, setTexOffsetX] = useState(0.0);
  const [texOffsetY, setTexOffsetY] = useState(0.0);
  const [generating, setGenerating] = useState(false);
  const [result, setResultUrl] = useState<string | null>(null);

  const outputCanvasRef = useRef<HTMLCanvasElement>(null);

  const loadImageData = useCallback((file: File): Promise<ImageState> => {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        resolve({ data, url, name: file.name });
      };
      img.onerror = reject;
      img.src = url;
    });
  }, []);

  const handleDepthFile = useCallback(async (file: File) => {
    const state = await loadImageData(file);
    setDepthImg(state);
    setResultUrl(null);
  }, [loadImageData]);

  const handleTextureFile = useCallback(async (file: File) => {
    const state = await loadImageData(file);
    setTextureImg(state);
    setResultUrl(null);
  }, [loadImageData]);

  const generate = useCallback(async () => {
    if (!depthImg || !textureImg) return;
    setGenerating(true);

    await new Promise(r => setTimeout(r, 10));

    const isJet = colorMap === 'auto' ? detectIsJet(depthImg.data) : colorMap === 'jet';
    const depth = extractDepthMap(depthImg.data, convention, isJet);

    const eyeSep = Math.round(depthImg.data.width * eyeSepFraction);
    const resultData = generateStereogram(
      depth,
      depthImg.data.width,
      depthImg.data.height,
      textureImg.data,
      { mu, eyeSep, showGuides, guideSize, texScale, texOffsetX, texOffsetY },
    );

    const canvas = outputCanvasRef.current!;
    canvas.width = resultData.width;
    canvas.height = resultData.height;
    const ctx = canvas.getContext('2d')!;
    ctx.putImageData(resultData, 0, 0);
    setResultUrl(canvas.toDataURL('image/png'));
    setGenerating(false);
  }, [depthImg, textureImg, convention, colorMap, mu, eyeSepFraction, showGuides, guideSize, texScale, texOffsetX, texOffsetY]);

  useEffect(() => {
    if (depthImg && textureImg) generate();
  }, [depthImg, textureImg, convention, colorMap, mu, eyeSepFraction, showGuides, guideSize, texScale, texOffsetX, texOffsetY]); // eslint-disable-line react-hooks/exhaustive-deps

  const detectedMode = depthImg
    ? (colorMap === 'auto'
        ? (detectIsJet(depthImg.data) ? 'jet auto-detected' : 'grayscale auto-detected')
        : colorMap)
    : null;

  return (
    <div className="app">
      <header>
        <h1>Autostereogram Maker</h1>
        <p>Cross your eyes until the two black dots merge into three — the 3D image will emerge.</p>
      </header>

      <div className="inputs-row">
        <DropZone
          label="Depth Map"
          hint="Grayscale or jet colormap · PNG, JPG, WebP"
          preview={depthImg?.url}
          filename={depthImg?.name}
          onFile={handleDepthFile}
        />
        <DropZone
          label="Texture"
          hint="Repeating or random texture · PNG, JPG, WebP"
          preview={textureImg?.url}
          filename={textureImg?.name}
          onFile={handleTextureFile}
        />
      </div>

      <div className="controls">

        <div className="control-group">
          <div className="control-group-title">Depth Map</div>
          <label>
            <span>Convention</span>
            <select value={convention} onChange={e => setConvention(e.target.value as DepthConvention)}>
              <option value="white-near">White = near</option>
              <option value="white-far">White = far</option>
            </select>
          </label>
          <label>
            <span>Colormap {detectedMode && <em className="detected">({detectedMode})</em>}</span>
            <select value={colorMap} onChange={e => setColorMap(e.target.value as ColorMapMode)}>
              <option value="auto">Auto-detect</option>
              <option value="grayscale">Grayscale</option>
              <option value="jet">Jet colormap</option>
            </select>
          </label>
        </div>

        <div className="control-group">
          <div className="control-group-title">Stereogram</div>
          <label>
            <span>Depth strength <strong>{mu.toFixed(2)}</strong></span>
            <input type="range" min="0.05" max="0.6" step="0.01"
              value={mu} onChange={e => setMu(parseFloat(e.target.value))} />
          </label>
          <label>
            <span>Eye separation <strong>{Math.round(eyeSepFraction * 100)}%</strong></span>
            <input type="range" min="0.05" max="0.35" step="0.005"
              value={eyeSepFraction} onChange={e => setEyeSepFraction(parseFloat(e.target.value))} />
          </label>
        </div>

        <div className="control-group">
          <div className="control-group-title">Texture</div>
          <label>
            <span>Scale <strong>{texScale.toFixed(2)}×</strong></span>
            <input type="range" min="0.1" max="4" step="0.05"
              value={texScale} onChange={e => setTexScale(parseFloat(e.target.value))} />
          </label>
          <label>
            <span>Offset X <strong>{Math.round(texOffsetX * 100)}%</strong></span>
            <input type="range" min="0" max="1" step="0.01"
              value={texOffsetX} onChange={e => setTexOffsetX(parseFloat(e.target.value))} />
          </label>
          <label>
            <span>Offset Y <strong>{Math.round(texOffsetY * 100)}%</strong></span>
            <input type="range" min="0" max="1" step="0.01"
              value={texOffsetY} onChange={e => setTexOffsetY(parseFloat(e.target.value))} />
          </label>
        </div>

        <div className="control-group">
          <div className="control-group-title">Alignment Guides</div>
          <label className="checkbox-label">
            <input type="checkbox" checked={showGuides}
              onChange={e => setShowGuides(e.target.checked)} />
            <span>Show guides</span>
          </label>
          {showGuides && (
            <label>
              <span>Size <strong>{guideSize}px</strong></span>
              <input type="range" min="6" max="40" step="1"
                value={guideSize} onChange={e => setGuideSize(parseInt(e.target.value))} />
            </label>
          )}
        </div>

      </div>

      <div className="output-section">
        {!depthImg && !textureImg && (
          <div className="placeholder">Upload a depth map and texture above to generate a stereogram.</div>
        )}
        {generating && <div className="spinner">Generating…</div>}
        <canvas ref={outputCanvasRef} className={result ? 'visible' : ''} />
        {result && (
          <a className="download-btn" href={result} download="stereogram.png">
            ↓ Download PNG
          </a>
        )}
      </div>
    </div>
  );
}

interface DropZoneProps {
  label: string;
  hint: string;
  preview?: string;
  filename?: string;
  onFile: (file: File) => void;
}

function DropZone({ label, hint, preview, filename, onFile }: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) onFile(file);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onFile(file);
  };

  return (
    <div
      className={`drop-zone ${dragging ? 'dragging' : ''} ${preview ? 'has-image' : ''}`}
      onClick={() => inputRef.current?.click()}
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleChange}
      />
      {preview ? (
        <>
          <img src={preview} alt={label} />
          <span className="filename">{filename}</span>
          <span className="replace-hint">Click to replace</span>
        </>
      ) : (
        <>
          <div className="drop-icon">↑</div>
          <strong>{label}</strong>
          <span className="hint">{hint}</span>
        </>
      )}
    </div>
  );
}

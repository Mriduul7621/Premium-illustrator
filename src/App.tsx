import Calculator from './components/Calculator';
import { AppGateCards } from './components/AppGateCards';

export default function App() {
  return (
    <div className="min-h-screen">
      <Calculator />
      {/* Mobile-web app download push + in-app force update
          (Mahadi 2026-12-24, Agent Hub pattern). */}
      <AppGateCards />
    </div>
  );
}

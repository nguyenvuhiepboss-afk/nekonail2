import App from './App';
import { useDemo } from './useDemo';

export default function DemoWorkspace() {
  const demo = useDemo();
  return <App data={demo} demo={demo} />;
}

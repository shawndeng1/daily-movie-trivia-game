import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { Table } from "./ui/table";
import type { State } from "@/lib/contracts";

export default function RoundChart({
  rounds,
}: Pick<NonNullable<State["statistics"]>, "rounds">) {
  return (
    <figure>
      <figcaption className="chart-key">
        <span>Average points</span>
        <span>Accuracy (%)</span>
      </figcaption>
      <div aria-hidden="true">
        <ResponsiveContainer width="100%" height={168}>
          <BarChart
            data={rounds}
            accessibilityLayer={false}
            margin={{ left: -20, right: 4, top: 8, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="round"
              axisLine={false}
              tickLine={false}
              tick={{ fill: "var(--muted)", fontSize: 12 }}
            />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 50, 100]}
              axisLine={false}
              tickLine={false}
              tick={{ fill: "var(--muted)", fontSize: 12 }}
            />
            <Bar
              dataKey="average"
              fill="var(--accent)"
              isAnimationActive={false}
              maxBarSize={16}
            />
            <Bar
              dataKey="accuracy"
              fill="var(--chart-accuracy)"
              isAnimationActive={false}
              maxBarSize={16}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details>
        <summary>Round-by-round figures</summary>
        <Table>
          <thead>
            <tr>
              <th>Round</th>
              <th>Avg / 100</th>
              <th>Accuracy</th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((r) => (
              <tr key={r.round}>
                <th>{r.round}</th>
                <td>{r.average}</td>
                <td>{r.accuracy}%</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </details>
    </figure>
  );
}

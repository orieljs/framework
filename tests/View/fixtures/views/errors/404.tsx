export default function NotFound({ status, message }: { status: number; message: string }) {
  return <h1>{status} | {message}</h1>
}

import Form from "next/form";

export function SearchBox({ value }: { value?: string }) {
  return (
    <Form action="/search" className="search" role="search">
      <label htmlFor="q" className="sr">Film or show name</label>
      <input id="q" name="q" type="search" required maxLength={100} defaultValue={value} key={value} placeholder="Film or show name" autoComplete="off" />
      <button className="button">Search</button>
    </Form>
  );
}

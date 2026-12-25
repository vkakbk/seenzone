import Form from "next/form";
import { Icon } from "./icon";

export function SearchBox({ value, id = "q" }: { value?: string; id?: string }) {
  return (
    <Form action="/search" className="search" role="search">
      <label htmlFor={id} className="sr">Film or show name</label>
      <Icon name="search" />
      <input id={id} name="q" type="search" required maxLength={100} defaultValue={value} key={value} placeholder="Search films and shows" autoComplete="off" />
      <button className="button">Search</button>
    </Form>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireManagerPage } from "@/lib/dal";
import { formatDate } from "@/lib/format";
import { getUsers } from "@/lib/queries";
import { ActiveToggle, NewUserDialog, RoleSelect } from "./user-dialogs";

export const metadata: Metadata = { title: "Users" };

export default function UsersPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Users" />
          <TableSkeleton rows={4} />
        </>
      }
    >
      <Users />
    </Suspense>
  );
}

async function Users() {
  const me = await requireManagerPage();
  const rows = await getUsers();

  return (
    <>
      <PageHeader
        title="Users"
        description="Who can log in, and what they're allowed to do."
        actions={<NewUserDialog />}
      />
      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Name</TableHead>
                <TableHead className="hidden sm:table-cell">Added</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="pr-4 text-right">Access</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((u) => {
                const self = u.id === me.id;
                return (
                  <TableRow key={u.id} className={u.active ? "" : "opacity-60"}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-2 font-medium">
                        {u.name}
                        {self && <Badge variant="secondary">You</Badge>}
                        {!u.active && <Badge variant="outline">Inactive</Badge>}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {u.email}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {formatDate(u.createdAt)}
                    </TableCell>
                    <TableCell>
                      <RoleSelect userId={u.id} role={u.role} disabled={self} />
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      <ActiveToggle
                        userId={u.id}
                        active={u.active}
                        disabled={self}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}

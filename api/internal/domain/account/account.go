// Package account holds the accounts that own devices, and who belongs to them.
package account

import (
	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
)

type Role string

const (
	RoleOwner    Role = "OWNER"
	RoleOperator Role = "OPERATOR"
	RoleViewer   Role = "VIEWER"
)

type Account struct {
	domain.BaseEntity
	Name     string
	Timezone string
}

type Member struct {
	domain.BaseEntity
	AccountID uuid.UUID
	UserID    uuid.UUID
	Role      Role
}

func (Member) TableName() string { return "account_members" }

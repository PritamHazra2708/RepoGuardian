"""Dependency inventory and known-vulnerability checks using OSV."""

import json
import re
import asyncio
from typing import Any
from urllib.parse import quote

import httpx

OSV_QUERY_BATCH_URL = "https://api.osv.dev/v1/querybatch"
OSV_VULNERABILITY_URL = "https://api.osv.dev/v1/vulns/{}"
MAX_PACKAGE_QUERIES = 500
MAX_VULNERABILITY_DETAILS = 30


def _exact_version(value: str) -> str | None:
    version = value.strip()
    if version.startswith(("^", "~", ">", "<", "=", "*", "x", "X")):
        return None
    if not re.fullmatch(r"\d+\.\d+(?:\.\d+)?[0-9A-Za-z.+_-]*", version):
        return None
    return version


def _package_lock_dependencies(path: str, content: str) -> list[dict[str, str]]:
    try:
        lock = json.loads(content)
    except (json.JSONDecodeError, TypeError):
        return []
    if not isinstance(lock, dict):
        return []

    packages = lock.get("packages")
    dependencies = []
    if isinstance(packages, dict):
        root = packages.get("", {})
        direct_scopes = {}
        if isinstance(root, dict):
            for section, scope in (
                ("dependencies", "runtime"),
                ("optionalDependencies", "optional"),
                ("devDependencies", "development"),
            ):
                values = root.get(section, {})
                if isinstance(values, dict):
                    direct_scopes.update({name: scope for name in values if isinstance(name, str)})
        for package_path, details in packages.items():
            if not isinstance(package_path, str) or not package_path.startswith("node_modules/"):
                continue
            if not isinstance(details, dict) or not isinstance(details.get("version"), str):
                continue
            name = details.get("name")
            if not isinstance(name, str) or not name:
                name = package_path[len("node_modules/"):]
            version = _exact_version(details["version"])
            if version:
                relative_path = package_path[len("node_modules/"):]
                parts = relative_path.split("/")
                top_level = len(parts) == 1 or (parts[0].startswith("@") and len(parts) == 2)
                scope = direct_scopes.get(name) if top_level else None
                if not scope:
                    scope = "transitive-development" if details.get("dev") else "transitive"
                dependencies.append(
                    {
                        "name": name,
                        "version": version,
                        "ecosystem": "npm",
                        "source": path,
                        "scope": scope,
                    }
                )
    else:
        _collect_legacy_npm_dependencies(lock.get("dependencies", {}), path, dependencies)
    return dependencies


def _collect_legacy_npm_dependencies(
    dependency_tree: Any,
    path: str,
    output: list[dict[str, str]],
) -> None:
    if not isinstance(dependency_tree, dict):
        return
    for name, details in dependency_tree.items():
        if not isinstance(details, dict):
            continue
        version = details.get("version")
        exact = _exact_version(version) if isinstance(version, str) else None
        if exact:
            output.append(
                {"name": name, "version": exact, "ecosystem": "npm", "source": path}
            )
        _collect_legacy_npm_dependencies(details.get("dependencies", {}), path, output)


def _python_requirements(path: str, content: str) -> list[dict[str, str]]:
    dependencies = []
    for line in content.splitlines():
        match = re.match(
            r"\s*([A-Za-z0-9_.-]+)\s*==\s*([A-Za-z0-9_.+!-]+)", line
        )
        if match:
            dependencies.append(
                {
                    "name": match.group(1),
                    "version": match.group(2),
                    "ecosystem": "PyPI",
                    "source": path,
                    "scope": "development" if "dev" in path.casefold() else "runtime",
                }
            )
    return dependencies


def collect_dependencies(files: list[dict]) -> tuple[list[dict[str, str]], list[str], bool]:
    dependencies: dict[tuple[str, str, str], dict[str, str]] = {}
    manifests = []
    for file in files:
        path = file.get("path", "")
        content = file.get("content", "")
        if not isinstance(path, str) or not isinstance(content, str):
            continue
        filename = path.rsplit("/", 1)[-1].casefold()
        found = []
        if filename in {"package-lock.json", ".package-lock.json"}:
            manifests.append(path)
            found = _package_lock_dependencies(path, content)
        elif filename in {"requirements.txt", "requirements-dev.txt"}:
            manifests.append(path)
            found = _python_requirements(path, content)
        elif filename == "package.json":
            manifests.append(path)
            try:
                package = json.loads(content)
            except (json.JSONDecodeError, TypeError):
                package = {}
            if isinstance(package, dict):
                for section in ("dependencies", "devDependencies", "optionalDependencies"):
                    items = package.get(section, {})
                    if not isinstance(items, dict):
                        continue
                    for name, specification in items.items():
                        exact = _exact_version(specification) if isinstance(specification, str) else None
                        if exact:
                            found.append(
                                {
                                    "name": name,
                                    "version": exact,
                                    "ecosystem": "npm",
                                    "source": path,
                                    "scope": {
                                        "dependencies": "runtime",
                                        "devDependencies": "development",
                                        "optionalDependencies": "optional",
                                    }[section],
                                }
                            )
        elif filename in {
            "pnpm-lock.yaml", "yarn.lock", "poetry.lock", "pipfile.lock",
            "cargo.lock", "go.mod", "composer.lock", "pyproject.toml",
        }:
            manifests.append(path)
        for dependency in found:
            key = (
                dependency["ecosystem"],
                dependency["name"].casefold(),
                dependency["version"],
            )
            existing = dependencies.get(key)
            if existing is None:
                dependencies[key] = {
                    **dependency,
                    "sources": [dependency["source"]],
                    "scopes": [dependency.get("scope", "unknown")],
                }
            else:
                if dependency["source"] not in existing["sources"]:
                    existing["sources"].append(dependency["source"])
                scope = dependency.get("scope", "unknown")
                if scope not in existing["scopes"]:
                    existing["scopes"].append(scope)
    inventory = list(dependencies.values())
    truncated = len(inventory) > MAX_PACKAGE_QUERIES
    return inventory[:MAX_PACKAGE_QUERIES], sorted(set(manifests)), truncated


def _severity(vulnerability: dict) -> str:
    database_specific = vulnerability.get("database_specific")
    if isinstance(database_specific, dict):
        severity = database_specific.get("severity")
        if isinstance(severity, str):
            normalized = severity.casefold()
            if normalized == "moderate":
                return "medium"
            if normalized in {"critical", "high", "medium", "low"}:
                return normalized
    for score in vulnerability.get("severity") or []:
        if not isinstance(score, dict) or not isinstance(score.get("score"), str):
            continue
        try:
            value = float(score["score"])
        except ValueError:
            continue
        if value >= 9:
            return "critical"
        if value >= 7:
            return "high"
        if value >= 4:
            return "medium"
        return "low"
    return "unknown"


def _vulnerability_summary(vulnerability: dict, fallback_id: str) -> dict:
    fixed_versions = []
    affected = vulnerability.get("affected", [])
    if isinstance(affected, list):
        for package in affected:
            if not isinstance(package, dict):
                continue
            for version_range in package.get("ranges") or []:
                if not isinstance(version_range, dict):
                    continue
                for event in version_range.get("events") or []:
                    if isinstance(event, dict) and isinstance(event.get("fixed"), str):
                        fixed_versions.append(event["fixed"])
    return {
        "id": vulnerability.get("id") or fallback_id,
        "summary": vulnerability.get("summary") or vulnerability.get("details", ""),
        "severity": _severity(vulnerability),
        "aliases": vulnerability.get("aliases", []),
        "fixed_versions": sorted(set(fixed_versions)),
        "url": f"https://osv.dev/vulnerability/{vulnerability.get('id', '')}",
    }


async def scan_dependencies(files: list[dict]) -> dict:
    dependencies, manifests, inventory_truncated = collect_dependencies(files)
    result = {
        "status": "available",
        "source": "OSV.dev",
        "manifest_files": manifests,
        "package_count": len(dependencies),
        "package_inventory_truncated": inventory_truncated,
        "vulnerability_check": "not_run",
        "vulnerable_packages": [],
        "notes": [],
    }
    if not manifests:
        result["status"] = "no_manifests"
        result["notes"].append("No supported npm or Python dependency manifests were found.")
        return result
    if not dependencies:
        result["vulnerability_check"] = "incomplete"
        result["notes"].append(
            "No exact dependency versions were available in the supported manifests."
        )
        return result
    if inventory_truncated:
        result["notes"].append(
            f"The exact-version inventory exceeded {MAX_PACKAGE_QUERIES}; only the first "
            f"{MAX_PACKAGE_QUERIES} package versions were checked."
        )

    queries = [
        {
            "package": {"name": item["name"], "ecosystem": item["ecosystem"]},
            "version": item["version"],
        }
        for item in dependencies
    ]
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=8.0)) as client:
            response = await client.post(OSV_QUERY_BATCH_URL, json={"queries": queries})
            response.raise_for_status()
            payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        result["vulnerability_check"] = "unavailable"
        result["notes"].append(f"OSV lookup failed: {type(exc).__name__}.")
        return result

    results = payload.get("results", []) if isinstance(payload, dict) else []
    if not isinstance(results, list):
        result["vulnerability_check"] = "unavailable"
        result["notes"].append("OSV returned an unexpected response.")
        return result

    vulnerabilities_by_id: dict[str, dict] = {}
    for dependency, query_result in zip(dependencies, results):
        if not isinstance(query_result, dict):
            continue
        vuln_ids = [
            item.get("id")
            for item in query_result.get("vulns") or []
            if isinstance(item, dict) and isinstance(item.get("id"), str)
        ]
        if vuln_ids:
            result["vulnerable_packages"].append(
                {**dependency, "vulnerability_ids": vuln_ids}
            )
            for vuln_id in vuln_ids:
                vulnerabilities_by_id.setdefault(
                    vuln_id,
                    {"id": vuln_id, "url": f"https://osv.dev/vulnerability/{vuln_id}"},
                )

    async def fetch_vulnerability(client: httpx.AsyncClient, vuln_id: str) -> tuple[str, dict]:
        try:
            response = await client.get(OSV_VULNERABILITY_URL.format(quote(vuln_id, safe="")))
            if response.is_success:
                payload = response.json()
                if isinstance(payload, dict):
                    return vuln_id, _vulnerability_summary(payload, vuln_id)
        except (httpx.HTTPError, ValueError):
            pass
        return vuln_id, {"id": vuln_id, "url": f"https://osv.dev/vulnerability/{vuln_id}"}

    vuln_ids = list(vulnerabilities_by_id)[:MAX_VULNERABILITY_DETAILS]
    async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=8.0)) as client:
        details = await asyncio.gather(
            *(fetch_vulnerability(client, vuln_id) for vuln_id in vuln_ids)
        )
    for vuln_id, detail in details:
        vulnerabilities_by_id[vuln_id] = detail

    for package in result["vulnerable_packages"]:
        package["vulnerabilities"] = [
            vulnerabilities_by_id.get(vuln_id, {"id": vuln_id})
            for vuln_id in package.pop("vulnerability_ids")
        ]
    result["vulnerability_check"] = "complete"
    result["vulnerable_package_count"] = len(result["vulnerable_packages"])
    if len(vulnerabilities_by_id) > MAX_VULNERABILITY_DETAILS:
        result["notes"].append(
            f"Detailed OSV records were limited to the first {MAX_VULNERABILITY_DETAILS} advisories."
        )
    if not results or len(results) < len(dependencies):
        result["notes"].append("OSV returned fewer results than queried package versions.")
    return result
